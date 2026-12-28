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
const SIP4_ID = "41641835981278297674709048158429742896491630983246105780664202897769759642271";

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

async function sendTx(wallet, to, data) {
  const nonce = Number(rpc("eth_getTransactionCount", [wallet.address, "pending"]));
  const gasPrice = BigInt(rpc("eth_gasPrice"));
  const estGas = BigInt(rpc("eth_estimateGas", [{ from: wallet.address, to, data }]));
  const signed = await wallet.signTransaction({
    to, data, nonce, chainId: CHAIN_ID,
    gasLimit: (estGas * 130n) / 100n,
    maxFeePerGas: gasPrice * 2n,
    maxPriorityFeePerGas: gasPrice > 1000000n ? gasPrice / 2n : 1000000n,
    type: 2,
  });
  const txHash = rpc("eth_sendRawTransaction", [signed]);
  const receipt = await waitForReceipt(txHash);
  return { txHash, blockNumber: Number(receipt.blockNumber), gasUsed: Number(receipt.gasUsed) };
}

async function main() {
  const wallet = new Wallet(JSON.parse(fs.readFileSync(WALLET_PATH, "utf8")).privateKey);
  const tokIface = new Interface(JSON.parse(fs.readFileSync(path.join(ARTIFACTS_DIR, "SorcoraToken.json"), "utf8")).abi);
  const govIface = new Interface(JSON.parse(fs.readFileSync(path.join(ARTIFACTS_DIR, "SorcoraGovernor.json"), "utf8")).abi);

  const stateHex = rpc("eth_call", [{ to: GOVERNOR_ADDR, data: govIface.encodeFunctionData("state", [SIP4_ID]) }, "latest"]);
  const stateNum = Number(BigInt(stateHex));
  const blockNow = Number(rpc("eth_blockNumber"));
  console.log("Current block:", blockNow, "SIP-4 state:", stateNum);

  const targets = RECIPIENTS.map(() => TOKEN_ADDR);
  const values = RECIPIENTS.map(() => 0n);
  const calldatas = RECIPIENTS.map((r) => tokIface.encodeFunctionData("transfer", [r, parseEther("1000")]));
  const descHash = keccak256(toUtf8Bytes(SIP4_DESC));

  if (stateNum === 4) {
    console.log("Queueing SIP-4...");
    const qData = govIface.encodeFunctionData("queue(uint256)", [SIP4_ID]);
    const qRes = await sendTx(wallet, GOVERNOR_ADDR, qData);
    console.log("QUEUED:", JSON.stringify(qRes));
    console.log("Waiting 66s for 60s Timelock...");
    await new Promise((res) => setTimeout(res, 66000));
    const eData = govIface.encodeFunctionData("execute(uint256)", [SIP4_ID]);
    const eRes = await sendTx(wallet, GOVERNOR_ADDR, eData);
    console.log("EXECUTED:", JSON.stringify(eRes));
  } else if (stateNum === 5) {
    console.log("Executing already-queued SIP-4...");
    const eData = govIface.encodeFunctionData("execute(uint256)", [SIP4_ID]);
    const eRes = await sendTx(wallet, GOVERNOR_ADDR, eData);
    console.log("EXECUTED:", JSON.stringify(eRes));
  } else {
    console.log("Not ready yet (need state 4=Succeeded or 5=Queued).");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
