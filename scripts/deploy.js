const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { Wallet, ContractFactory, Interface, parseEther, formatEther, keccak256, toUtf8Bytes } = require("ethers");

const RPC_URL = "https://sepolia.base.org";
const CHAIN_ID = 84532;
const ROOT = path.resolve(__dirname, "..");
const ARTIFACTS_DIR = path.join(ROOT, "artifacts");
const WALLET_PATH = "/workspace/.secrets/wallet.json";
const DEPLOYMENTS_PATH = path.join(ROOT, "deployments.base-sepolia.json");
const DRY_RUN = process.argv.includes("--dry-run");

function rpc(method, params = []) {
  const payload = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const out = execFileSync(
    "curl",
    ["-sS", "--max-time", "25", "-X", "POST", RPC_URL, "-H", "Content-Type: application/json", "-d", payload],
    { encoding: "utf8" }
  );
  const res = JSON.parse(out);
  if (res.error) throw new Error(`RPC ${method} error: ${JSON.stringify(res.error)}`);
  return res.result;
}

function loadArtifact(name) {
  return JSON.parse(fs.readFileSync(path.join(ARTIFACTS_DIR, `${name}.json`), "utf8"));
}

async function waitForReceipt(txHash, maxPolls = 40) {
  for (let i = 0; i < maxPolls; i++) {
    const receipt = rpc("eth_getTransactionReceipt", [txHash]);
    if (receipt) {
      if (receipt.status !== "0x1") {
        throw new Error(`Transaction ${txHash} REVERTED!`);
      }
      return receipt;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Timed out waiting for receipt: ${txHash}`);
}

async function main() {
  const walletData = JSON.parse(fs.readFileSync(WALLET_PATH, "utf8"));
  const wallet = new Wallet(walletData.privateKey);
  const address = wallet.address;

  const balanceHex = rpc("eth_getBalance", [address, "latest"]);
  const balance = BigInt(balanceHex);
  const gasPriceHex = rpc("eth_gasPrice", []);
  const gasPrice = BigInt(gasPriceHex);
  const maxFeePerGas = gasPrice * 2n + 1000000n;
  const maxPriorityFeePerGas = 1000000n; // 0.001 gwei on Base Sepolia
  let nonce = Number(BigInt(rpc("eth_getTransactionCount", [address, "latest"])));

  console.log(`Deployer: ${address}`);
  console.log(`Balance:  ${formatEther(balance)} ETH`);
  console.log(`GasPrice: ${gasPrice} wei | Nonce: ${nonce} | DryRun: ${DRY_RUN}`);

  const tokenArt = loadArtifact("SorcoraToken");
  const timelockArt = loadArtifact("SorcoraTimelock");
  const governorArt = loadArtifact("SorcoraGovernor");

  const tokenFactory = new ContractFactory(tokenArt.abi, tokenArt.bytecode);
  const timelockFactory = new ContractFactory(timelockArt.abi, timelockArt.bytecode);
  const governorFactory = new ContractFactory(governorArt.abi, governorArt.bytecode);

  const tokenDeployTx = await tokenFactory.getDeployTransaction(address);
  const timelockDeployTx = await timelockFactory.getDeployTransaction(60, [], ["0x0000000000000000000000000000000000000000"], address);

  const estToken = BigInt(rpc("eth_estimateGas", [{ from: address, data: tokenDeployTx.data }]));
  const estTimelock = BigInt(rpc("eth_estimateGas", [{ from: address, data: timelockDeployTx.data }]));
  const estGov = 4500000n; // Governor constructor calls token.CLOCK_MODE(), estimated conservatively

  const totalEstGas = estToken + estTimelock + estGov + 600000n; // + setup txs
  const estCost = totalEstGas * maxFeePerGas;
  console.log(`Gas estimates: Token=${estToken}, Timelock=${estTimelock}, Governor=${estGov}`);
  console.log(`Estimated total cost (with 2x buffer): ${formatEther(estCost)} ETH`);

  if (DRY_RUN) {
    console.log("Dry run complete. Ready to deploy!");
    return;
  }

  async function sendTx(txReq, label) {
    const est = BigInt(rpc("eth_estimateGas", [{ from: address, to: txReq.to, data: txReq.data, value: txReq.value ? "0x" + txReq.value.toString(16) : undefined }]));
    const gasLimit = (est * 125n) / 100n;
    const signed = await wallet.signTransaction({
      chainId: CHAIN_ID,
      type: 2,
      nonce: nonce++,
      maxFeePerGas,
      maxPriorityFeePerGas,
      gasLimit,
      ...txReq,
    });
    const txHash = rpc("eth_sendRawTransaction", [signed]);
    console.log(`[${label}] Sent tx: ${txHash}`);
    const receipt = await waitForReceipt(txHash);
    console.log(`[${label}] Confirmed in block ${Number(BigInt(receipt.blockNumber))} (gasUsed=${Number(BigInt(receipt.gasUsed))})`);
    return receipt;
  }

  // 1. Deploy SorcoraToken
  const tokenReceipt = await sendTx({ data: tokenDeployTx.data }, "Deploy SorcoraToken");
  const tokenAddress = tokenReceipt.contractAddress;
  console.log(`SorcoraToken ($SCR): ${tokenAddress}`);

  // 2. Deploy SorcoraTimelock (minDelay = 60s, proposers = [], executors = [address(0)], admin = deployer)
  const timelockReceipt = await sendTx({ data: timelockDeployTx.data }, "Deploy SorcoraTimelock");
  const timelockAddress = timelockReceipt.contractAddress;
  console.log(`SorcoraTimelock: ${timelockAddress}`);

  // 3. Deploy SorcoraGovernor
  const govDeployTx = await governorFactory.getDeployTransaction(tokenAddress, timelockAddress);
  const govReceipt = await sendTx({ data: govDeployTx.data }, "Deploy SorcoraGovernor");
  const governorAddress = govReceipt.contractAddress;
  console.log(`SorcoraGovernor: ${governorAddress}`);

  // 4. Grant PROPOSER_ROLE and CANCELLER_ROLE on Timelock to Governor
  const tlIface = new Interface(timelockArt.abi);
  const PROPOSER_ROLE = keccak256(toUtf8Bytes("PROPOSER_ROLE"));
  const CANCELLER_ROLE = keccak256(toUtf8Bytes("CANCELLER_ROLE"));
  const DEFAULT_ADMIN_ROLE = "0x" + "00".repeat(32);

  await sendTx(
    { to: timelockAddress, data: tlIface.encodeFunctionData("grantRole", [PROPOSER_ROLE, governorAddress]) },
    "Timelock grantRole(PROPOSER, Governor)"
  );
  await sendTx(
    { to: timelockAddress, data: tlIface.encodeFunctionData("grantRole", [CANCELLER_ROLE, governorAddress]) },
    "Timelock grantRole(CANCELLER, Governor)"
  );
  // Renounce deployer's admin role so only the DAO controls the Timelock!
  await sendTx(
    { to: timelockAddress, data: tlIface.encodeFunctionData("renounceRole", [DEFAULT_ADMIN_ROLE, address]) },
    "Timelock renounceRole(DEFAULT_ADMIN, deployer)"
  );

  // 5. Fund DAO Treasury with 200,000 $SCR + self-delegate deployer's 50,000 $SCR
  const tokIface = new Interface(tokenArt.abi);
  await sendTx(
    { to: tokenAddress, data: tokIface.encodeFunctionData("transfer", [timelockAddress, parseEther("200000")]) },
    "Fund Timelock Treasury with 200,000 $SCR"
  );
  await sendTx(
    { to: tokenAddress, data: tokIface.encodeFunctionData("delegate", [address]) },
    "Self-delegate founder 50,000 $SCR"
  );

  // 6. Create Proposal #1: Allocate 5,000 $SCR Genesis Builder Grant Pool (sent to founder multisig/escrow or demo recipient)
  // Wait 2 blocks so voting power checkpoint is in the past
  await new Promise((r) => setTimeout(r, 4500));
  const govIface = new Interface(governorArt.abi);
  const prop1Desc = "SIP-1: Authorize 5,000 $SCR Genesis Builder & Auditor Grant from Sorcora Commons Treasury for Base Sepolia DAO integrations and verified smart-contract reviews.";
  const transferCalldata = tokIface.encodeFunctionData("transfer", [address, parseEther("5000")]);
  const propReceipt = await sendTx(
    {
      to: governorAddress,
      data: govIface.encodeFunctionData("propose", [[tokenAddress], [0n], [transferCalldata], prop1Desc]),
    },
    "Create Proposal SIP-1"
  );

  const finalBalance = BigInt(rpc("eth_getBalance", [address, "latest"]));
  const deployment = {
    network: "base-sepolia",
    chainId: CHAIN_ID,
    rpcUrl: RPC_URL,
    explorer: "https://sepolia.basescan.org",
    deployer: address,
    deployedAt: new Date().toISOString(),
    contracts: {
      SorcoraToken: { address: tokenAddress, txHash: tokenReceipt.transactionHash },
      SorcoraTimelock: { address: timelockAddress, txHash: timelockReceipt.transactionHash },
      SorcoraGovernor: { address: governorAddress, txHash: govReceipt.transactionHash },
    },
    proposal1: {
      txHash: propReceipt.transactionHash,
      description: prop1Desc,
    },
    remainingEth: formatEther(finalBalance),
  };

  fs.writeFileSync(DEPLOYMENTS_PATH, JSON.stringify(deployment, null, 2));
  console.log("\n=== DEPLOYMENT COMPLETE ===");
  console.log(JSON.stringify(deployment, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
