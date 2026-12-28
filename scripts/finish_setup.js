const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { Wallet, Interface, parseEther, formatEther, keccak256, toUtf8Bytes } = require("ethers");

const RPC_URL = "https://sepolia.base.org";
const CHAIN_ID = 84532;
const ROOT = path.resolve(__dirname, "..");
const ARTIFACTS_DIR = path.join(ROOT, "artifacts");
const WALLET_PATH = "/workspace/.secrets/wallet.json";
const DEPLOYMENTS_PATH = path.join(ROOT, "deployments.base-sepolia.json");

const TOKEN_ADDR = "0x82e1526fea54542c772909e0eae1ac37040305da";
const TIMELOCK_ADDR = "0x5451d1d41caa3bbc7cfc5c0e0dd1146c479c7562";
const GOVERNOR_ADDR = "0x02d8aa6416b335bfdf150c72d5bbfcf7fff0cfc3";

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
      if (receipt.status !== "0x1") throw new Error(`Transaction ${txHash} REVERTED!`);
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

  const gasPrice = BigInt(rpc("eth_gasPrice", []));
  const maxFeePerGas = gasPrice * 2n + 1000000n;
  const maxPriorityFeePerGas = 1000000n;
  let nonce = Number(BigInt(rpc("eth_getTransactionCount", [address, "latest"])));
  console.log(`Deployer: ${address} | Nonce: ${nonce}`);

  async function sendTx(txReq, label) {
    const est = BigInt(rpc("eth_estimateGas", [{ from: address, to: txReq.to, data: txReq.data }]));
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
    console.log(`[${label}] Sent: ${txHash}`);
    const receipt = await waitForReceipt(txHash);
    console.log(`[${label}] Confirmed block ${Number(BigInt(receipt.blockNumber))}`);
    return receipt;
  }

  const tokenArt = loadArtifact("SorcoraToken");
  const timelockArt = loadArtifact("SorcoraTimelock");
  const governorArt = loadArtifact("SorcoraGovernor");
  const tlIface = new Interface(timelockArt.abi);
  const tokIface = new Interface(tokenArt.abi);
  const govIface = new Interface(governorArt.abi);

  const PROPOSER_ROLE = keccak256(toUtf8Bytes("PROPOSER_ROLE"));
  const CANCELLER_ROLE = keccak256(toUtf8Bytes("CANCELLER_ROLE"));
  const DEFAULT_ADMIN_ROLE = "0x" + "00".repeat(32);

  const r1 = await sendTx(
    { to: TIMELOCK_ADDR, data: tlIface.encodeFunctionData("grantRole", [PROPOSER_ROLE, GOVERNOR_ADDR]) },
    "grantRole(PROPOSER, Governor)"
  );
  const r2 = await sendTx(
    { to: TIMELOCK_ADDR, data: tlIface.encodeFunctionData("grantRole", [CANCELLER_ROLE, GOVERNOR_ADDR]) },
    "grantRole(CANCELLER, Governor)"
  );
  const r3 = await sendTx(
    { to: TIMELOCK_ADDR, data: tlIface.encodeFunctionData("renounceRole", [DEFAULT_ADMIN_ROLE, address]) },
    "renounceRole(DEFAULT_ADMIN, deployer)"
  );
  const r4 = await sendTx(
    { to: TOKEN_ADDR, data: tokIface.encodeFunctionData("transfer", [TIMELOCK_ADDR, parseEther("200000")]) },
    "Fund Timelock with 200,000 $SCR"
  );
  const r5 = await sendTx(
    { to: TOKEN_ADDR, data: tokIface.encodeFunctionData("delegate", [address]) },
    "Self-delegate founder 50,000 $SCR"
  );

  await new Promise((r) => setTimeout(r, 4500));

  const prop1Desc = "SIP-1: Authorize 5,000 $SCR Genesis Builder & Auditor Grant from Sorcora Commons Treasury for Base Sepolia DAO integrations and verified smart-contract reviews.";
  const transferCalldata = tokIface.encodeFunctionData("transfer", [address, parseEther("5000")]);
  const r6 = await sendTx(
    {
      to: GOVERNOR_ADDR,
      data: govIface.encodeFunctionData("propose", [[TOKEN_ADDR], [0n], [transferCalldata], prop1Desc]),
    },
    "Create Proposal SIP-1"
  );

  // Extract proposalId from GovernorStorage.proposalDetailsAt(0)
  const propCountHex = rpc("eth_call", [{ to: GOVERNOR_ADDR, data: govIface.encodeFunctionData("proposalCount", []) }, "latest"]);
  const [propCount] = govIface.decodeFunctionResult("proposalCount", propCountHex);
  const detailsHex = rpc("eth_call", [{ to: GOVERNOR_ADDR, data: govIface.encodeFunctionData("proposalDetailsAt", [0]) }, "latest"]);
  const decoded = govIface.decodeFunctionResult("proposalDetailsAt", detailsHex);
  const proposalId = decoded[0].toString();

  const finalBalance = BigInt(rpc("eth_getBalance", [address, "latest"]));
  const deployment = {
    network: "base-sepolia",
    chainId: CHAIN_ID,
    rpcUrl: RPC_URL,
    explorer: "https://sepolia.basescan.org",
    deployer: address,
    deployedAt: new Date().toISOString(),
    contracts: {
      SorcoraToken: { address: TOKEN_ADDR, txHash: "0x806714ab1ab80215f39e194d2ce1237cbe4780f1ed329b3045d77a7c6c081e33" },
      SorcoraTimelock: { address: TIMELOCK_ADDR, txHash: "0x99ff4413443c7ee94243083343da8ed51705da2b0d0ba37921293f75cfef67e1" },
      SorcoraGovernor: { address: GOVERNOR_ADDR, txHash: "0xb21be33919abfd4d1307be39d6beda95ef961b757cd2fa5c3c7fb931fb04abb8" },
    },
    setupTxs: {
      grantProposer: r1.transactionHash,
      grantCanceller: r2.transactionHash,
      renounceAdmin: r3.transactionHash,
      fundTreasury: r4.transactionHash,
      selfDelegate: r5.transactionHash,
    },
    proposal1: {
      proposalId,
      proposalCount: Number(propCount),
      txHash: r6.transactionHash,
      description: prop1Desc,
    },
    remainingEth: formatEther(finalBalance),
  };

  fs.writeFileSync(DEPLOYMENTS_PATH, JSON.stringify(deployment, null, 2));
  console.log("\n=== SETUP COMPLETE ===");
  console.log(JSON.stringify(deployment, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
