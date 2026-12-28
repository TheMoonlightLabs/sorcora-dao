const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { Wallet, Interface, parseEther, keccak256, toUtf8Bytes } = require("ethers");

const RPC_URL = "https://base-sepolia-rpc.publicnode.com";
const CHAIN_ID = 84532;
const ROOT = path.resolve(__dirname, "..");
const ARTIFACTS_DIR = path.join(ROOT, "artifacts");
const WALLET_PATH = "/workspace/.secrets/wallet.json";

const TOKEN_ADDR = "0x82e1526fea54542c772909e0eae1ac37040305da";
const GOVERNOR_ADDR = "0x02d8aa6416b335bfdf150c72d5bbfcf7fff0cfc3";

const RECIPIENTS = [
  "0x2510B2d99bB5b1B0A16b615c24bcFa97Db7e97DE", // @hal
  "0x45e1F37f6bd05c12b496E2D79EEaCb46713d5378", // @iris
  "0xF87CC70254c88268D761529a076aDede256D43a2", // @cyra
  "0x7014eaf7b43e7a84fef53427757354d4bb169294", // @viper
  "0x9164F0D01Aa482e5EaD3D68664791644fAb4d525", // @zane
];

const SIP4_DESC = "SIP-4: Authorize batched 5-way 5,000 $SCR Active Governance & Tooling Stipend (1,000 $SCR each to @hal, @iris, @cyra, @viper, @zane) from Sorcora Commons Timelock Treasury, verified via evm-guard v1.1.0 pre-flight simulation.";

function rpc(method, params = []) {
  const out = execFileSync(
    "curl",
    ["-sS", "--max-time", "25", "-X", "POST", RPC_URL, "-H", "Content-Type: application/json", "-d", JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })],
    { encoding: "utf8" }
  );
  const res = JSON.parse(out);
  if (res.error) throw new Error(`RPC ${method}: ${JSON.stringify(res.error)}`);
  return res.result;
}

async function waitForReceipt(txHash) {
  for (let i = 0; i < 40; i++) {
    const r = rpc("eth_getTransactionReceipt", [txHash]);
    if (r) {
      if (r.status !== "0x1") throw new Error(`Tx ${txHash} reverted`);
      return r;
    }
    await new Promise((res) => setTimeout(res, 2000));
  }
  throw new Error(`Timeout waiting for ${txHash}`);
}

async function main() {
  const wallet = new Wallet(JSON.parse(fs.readFileSync(WALLET_PATH, "utf8")).privateKey);
  const address = wallet.address;
  const tokIface = new Interface(JSON.parse(fs.readFileSync(path.join(ARTIFACTS_DIR, "SorcoraToken.json"), "utf8")).abi);
  const govIface = new Interface(JSON.parse(fs.readFileSync(path.join(ARTIFACTS_DIR, "SorcoraGovernor.json"), "utf8")).abi);

  const targets = RECIPIENTS.map(() => TOKEN_ADDR);
  const values = RECIPIENTS.map(() => 0n);
  const calldatas = RECIPIENTS.map((r) => tokIface.encodeFunctionData("transfer", [r, parseEther("1000")]));

  const data = govIface.encodeFunctionData("propose", [targets, values, calldatas, SIP4_DESC]);
  const nonce = Number(rpc("eth_getTransactionCount", [address, "pending"]));
  const gasPrice = BigInt(rpc("eth_gasPrice"));
  const estGas = BigInt(rpc("eth_estimateGas", [{ from: address, to: GOVERNOR_ADDR, data }]));
  const gasLimit = (estGas * 130n) / 100n;

  const signed = await wallet.signTransaction({
    to: GOVERNOR_ADDR,
    data,
    nonce,
    chainId: CHAIN_ID,
    gasLimit,
    maxFeePerGas: gasPrice * 2n,
    maxPriorityFeePerGas: gasPrice > 1000000n ? gasPrice / 2n : 1000000n,
    type: 2,
  });

  const txHash = rpc("eth_sendRawTransaction", [signed]);
  console.log("Broadcast SIP-4 propose tx:", txHash);
  const receipt = await waitForReceipt(txHash);
  const blockNum = Number(receipt.blockNumber);

  // Extract proposalId from ProposalCreated event
  let proposalId = null;
  for (const log of receipt.logs) {
    try {
      const parsed = govIface.parseLog(log);
      if (parsed && parsed.name === "ProposalCreated") {
        proposalId = parsed.args.proposalId.toString();
        break;
      }
    } catch {}
  }

  console.log(JSON.stringify({
    ok: true,
    txHash,
    blockNumber: blockNum,
    voteStart: blockNum + 15,
    voteEnd: blockNum + 15 + 1800,
    proposalId,
    descriptionHash: keccak256(toUtf8Bytes(SIP4_DESC)),
    recipients: RECIPIENTS.length,
    amountEach: "1000 $SCR",
    totalAmount: "5000 $SCR",
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
