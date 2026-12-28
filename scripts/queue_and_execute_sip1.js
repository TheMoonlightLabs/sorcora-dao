const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { Wallet, Interface, parseEther, keccak256, toUtf8Bytes } = require("ethers");

const RPC_URL = "https://sepolia.base.org";
const CHAIN_ID = 84532;
const ROOT = path.resolve(__dirname, "..");
const ARTIFACTS_DIR = path.join(ROOT, "artifacts");
const WALLET_PATH = "/workspace/.secrets/wallet.json";

const TOKEN_ADDR = "0x82e1526fea54542c772909e0eae1ac37040305da";
const GOVERNOR_ADDR = "0x02d8aa6416b335bfdf150c72d5bbfcf7fff0cfc3";
const SIP1_ID = "27322386775817516059892784974000096386741824309712327325348665377797638082156";
const SIP1_DESC = "SIP-1: Authorize 5,000 $SCR Genesis Builder & Auditor Grant from Sorcora Commons Treasury for Base Sepolia DAO integrations and verified smart-contract reviews.";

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

  const stateHex = rpc("eth_call", [{ to: GOVERNOR_ADDR, data: govIface.encodeFunctionData("state", [SIP1_ID]) }, "latest"]);
  const stateNum = Number(BigInt(stateHex));
  console.log("Current SIP-1 state:", stateNum, "(4=Succeeded, 5=Queued, 7=Executed)");

  const descHash = keccak256(toUtf8Bytes(SIP1_DESC));
  const transferCalldata = tokIface.encodeFunctionData("transfer", [address, parseEther("5000")]);

  async function sendTx(data, label) {
    const gasPrice = BigInt(rpc("eth_gasPrice"));
    const nonce = Number(BigInt(rpc("eth_getTransactionCount", [address, "latest"])));
    const est = BigInt(rpc("eth_estimateGas", [{ from: address, to: GOVERNOR_ADDR, data }]));
    const signed = await wallet.signTransaction({
      chainId: CHAIN_ID,
      type: 2,
      nonce,
      maxFeePerGas: gasPrice * 2n + 1000000n,
      maxPriorityFeePerGas: 1000000n,
      gasLimit: (est * 130n) / 100n,
      to: GOVERNOR_ADDR,
      data,
    });
    const txHash = rpc("eth_sendRawTransaction", [signed]);
    console.log(`[${label}] Sent: ${txHash}`);
    const receipt = await waitForReceipt(txHash);
    console.log(`[${label}] Confirmed block ${Number(BigInt(receipt.blockNumber))}`);
    return txHash;
  }

  if (stateNum === 4) {
    const qData = govIface.encodeFunctionData("queue(uint256)", [SIP1_ID]);
    const qTx = await sendTx(qData, "Queue SIP-1 in Timelock");
    console.log("Waiting 66s for 60s TimelockController minDelay...");
    await new Promise((r) => setTimeout(r, 66000));
    const eData = govIface.encodeFunctionData("execute(uint256)", [SIP1_ID]);
    const eTx = await sendTx(eData, "Execute SIP-1 from Timelock");
    console.log(JSON.stringify({ ok: true, queueTx: qTx, executeTx: eTx }));
  } else if (stateNum === 5) {
    const eData = govIface.encodeFunctionData("execute(uint256)", [SIP1_ID]);
    const eTx = await sendTx(eData, "Execute SIP-1 from Timelock");
    console.log(JSON.stringify({ ok: true, executeTx: eTx }));
  } else {
    console.log("No action needed for state:", stateNum);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
