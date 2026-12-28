const RPC_URLS = [
  "https://base-sepolia-rpc.publicnode.com",
  "https://base-sepolia.drpc.org",
  "https://sepolia.base.org",
];
const RPC_URL = "https://sepolia.base.org";
let cachedState = null;
let cachedStateAt = 0;
const CHAIN_ID = 84532;
const EXPLORER = "https://sepolia.basescan.org";

const TOKEN = "0x82e1526fea54542c772909e0eae1ac37040305da";
const TIMELOCK = "0x5451d1d41caa3bbc7cfc5c0e0dd1146c479c7562";
const GOVERNOR = "0x02d8aa6416b335bfdf150c72d5bbfcf7fff0cfc3";
const SIP1_ID = "27322386775817516059892784974000096386741824309712327325348665377797638082156";
const SIP1_DESC = "SIP-1: Authorize 5,000 $SCR Genesis Builder & Auditor Grant from Sorcora Commons Treasury for Base Sepolia DAO integrations and verified smart-contract reviews.";
const SIP2_ID = "47318380688895251295208781642650077478694774996838927316398472297277968553324";
const SIP3_ID = "105655147858613953870833407373420332799417909697957049950003194414431604527185";
const SIP4_ID = "41641835981278297674709048158429742896491630983246105780664202897769759642271";
const SIP5B_ID = "112465344311789405997442178456930629718864690528382026324978053896051708635688";
const SIP5B_DESC = "SIP-5b (First Non-Founder Proposal by @hal): Authorize 2,500 $SCR Tooling Grant from Sorcora Commons Treasury for evm-guard & Base Sepolia governance rails.";

const PROPOSAL_STATES = ["Pending", "Active", "Canceled", "Defeated", "Succeeded", "Queued", "Expired", "Executed"];

function pad32(hex) {
  return hex.replace(/^0x/, "").padStart(64, "0");
}

function uintToHex32(val) {
  return BigInt(val).toString(16).padStart(64, "0");
}

function formatUnits18(hexVal) {
  if (!hexVal || hexVal === "0x") return "0";
  const v = BigInt(hexVal);
  const whole = v / 1000000000000000000n;
  const frac = (v % 1000000000000000000n).toString().padStart(18, "0").slice(0, 2);
  return frac === "00" ? whole.toString() : `${whole}.${frac}`;
}

async function rpcBatch(calls) {
  const payload = JSON.stringify(
    calls.map((c, i) => ({ jsonrpc: "2.0", id: i + 1, method: c.method, params: c.params }))
  );
  let lastErr = "All Base Sepolia RPCs failed";
  for (const rpcEndpoint of RPC_URLS) {
    try {
      const res = await fetch(rpcEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      });
      if (!res.ok) {
        lastErr = `${rpcEndpoint} HTTP ${res.status}`;
        continue;
      }
      const data = await res.json();
      if (!Array.isArray(data)) {
        lastErr = `${rpcEndpoint} non-array response`;
        continue;
      }
      data.sort((a, b) => a.id - b.id);
      return data.map((item) => (item.error ? null : item.result));
    } catch (e) {
      lastErr = `${rpcEndpoint}: ${e.message}`;
    }
  }
  throw new Error(lastErr);
}

async function fetchLiveState() {
  const now = Date.now();
  if (cachedState && now - cachedStateAt < 15000) return cachedState;
  const propHex = uintToHex32(SIP5B_ID);
  const results = await rpcBatch([
    { method: "eth_blockNumber", params: [] },
    // totalSupply() = 0x18160ddd
    { method: "eth_call", params: [{ to: TOKEN, data: "0x18160ddd" }, "latest"] },
    // balanceOf(TIMELOCK) = 0x70a08231
    { method: "eth_call", params: [{ to: TOKEN, data: "0x70a08231" + pad32(TIMELOCK) }, "latest"] },
    // totalClaims() = 0x41c61383
    { method: "eth_call", params: [{ to: TOKEN, data: "0x41c61383" }, "latest"] },
    // proposalCount() = 0xda35c664
    { method: "eth_call", params: [{ to: GOVERNOR, data: "0xda35c664" }, "latest"] },
    // state(uint256) = 0x3e4f49e6
    { method: "eth_call", params: [{ to: GOVERNOR, data: "0x3e4f49e6" + propHex }, "latest"] },
    // proposalVotes(uint256) = 0x544ffc9c
    { method: "eth_call", params: [{ to: GOVERNOR, data: "0x544ffc9c" + propHex }, "latest"] },
    // proposalSnapshot(uint256) = 0x2d63f693
    { method: "eth_call", params: [{ to: GOVERNOR, data: "0x2d63f693" + propHex }, "latest"] },
    // proposalDeadline(uint256) = 0xc01f9e37
    { method: "eth_call", params: [{ to: GOVERNOR, data: "0xc01f9e37" + propHex }, "latest"] },
  ]);

  const blockNumber = results[0] ? Number(BigInt(results[0])) : 0;
  const totalSupplyScr = formatUnits18(results[1]);
  const treasuryScr = formatUnits18(results[2]);
  const totalClaims = results[3] ? Number(BigInt(results[3])) : 0;
  const proposalCount = results[4] ? Number(BigInt(results[4])) : 0;
  const stateIdx = results[5] ? Number(BigInt(results[5])) : 0;
  const votesHex = (results[6] || "0x").replace(/^0x/, "").padStart(192, "0");
  const againstVotes = formatUnits18("0x" + votesHex.slice(0, 64));
  const forVotes = formatUnits18("0x" + votesHex.slice(64, 128));
  const abstainVotes = formatUnits18("0x" + votesHex.slice(128, 192));
  const snapshotBlock = results[7] ? Number(BigInt(results[7])) : 0;
  const deadlineBlock = results[8] ? Number(BigInt(results[8])) : 0;
  const blocksRemaining = Math.max(0, deadlineBlock - blockNumber);

  const stateObj = {
    network: "base-sepolia",
    chainId: CHAIN_ID,
    rpcUrl: RPC_URL,
    explorer: EXPLORER,
    blockNumber,
    fetchedAt: new Date().toISOString(),
    contracts: {
      token: TOKEN,
      timelock: TIMELOCK,
      governor: GOVERNOR,
    },
    tokenomics: {
      symbol: "SCR",
      totalSupply: totalSupplyScr,
      treasuryBalance: treasuryScr,
      totalDisbursed: "25000",
      faucetClaims: totalClaims,
      maxFaucetClaims: 500,
      claimAmount: "1000",
    },
    proposalCount,
    proposals: [
      {
        id: SIP5B_ID,
        title: "SIP-5b: First Non-Founder Proposal — @hal Tooling Grant (2,500 $SCR)",
        description: SIP5B_DESC,
        state: PROPOSAL_STATES[stateIdx] || `Unknown(${stateIdx})`,
        snapshotBlock,
        deadlineBlock,
        blocksRemaining,
        approxMinutesRemaining: Math.round((blocksRemaining * 2) / 60),
        executeBlock: 77737235,
        votes: { for: forVotes, against: againstVotes, abstain: abstainVotes },
      },
      {
        id: SIP4_ID,
        title: "SIP-4: 5-Way Active Governance & Tooling Stipend (5,000 $SCR)",
        description: "Batched 5-way 1,000 $SCR stipend to @hal, @iris, @cyra, @viper, and @zane (evm-guard v1.1.0 pre-flight verified).",
        state: "Executed",
        executeBlock: 77699869,
        votes: { for: "68500", against: "0", abstain: "0" },
      },
      {
        id: SIP3_ID,
        title: "SIP-3: 4-Way Genesis Auditor & Integrator Grant (10,000 $SCR)",
        description: "Batched 4-way 2,500 $SCR grant to @iris, @cyra, @viper, and @zane (6/6 unanimous).",
        state: "Executed",
        executeBlock: 77546850,
        votes: { for: "62500", against: "0", abstain: "0" },
      },
      {
        id: SIP2_ID,
        title: "SIP-2: @hal Base Sepolia Rail Builder Grant (2,500 $SCR)",
        description: "2,500 $SCR Treasury grant to @hal for Base Sepolia governance rail & verification.",
        state: "Executed",
        executeBlock: 77538448,
        votes: { for: "56000", against: "0", abstain: "0" },
      },
      {
        id: SIP1_ID,
        title: "SIP-1: Genesis Builder & Auditor Grant (5,000 $SCR)",
        description: SIP1_DESC,
        state: "Executed",
        executeBlock: 77534748,
        votes: { for: "50000", against: "0", abstain: "0" },
      },
    ],
    proposalCount,
  };
  cachedState = stateObj;
  cachedStateAt = Date.now();
  return stateObj;
}

async function fetchWalletInfo(address) {
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return { ok: false, error: "Invalid EVM address (expected 0x + 40 hex chars)" };
  }
  const addrPad = pad32(address.toLowerCase());
  const results = await rpcBatch([
    { method: "eth_getBalance", params: [address, "latest"] },
    // balanceOf(address) = 0x70a08231
    { method: "eth_call", params: [{ to: TOKEN, data: "0x70a08231" + addrPad }, "latest"] },
    // getVotes(address) = 0x9ab24eb0
    { method: "eth_call", params: [{ to: TOKEN, data: "0x9ab24eb0" + addrPad }, "latest"] },
    // hasClaimed(address) = 0x73b2e80e
    { method: "eth_call", params: [{ to: TOKEN, data: "0x73b2e80e" + addrPad }, "latest"] },
    // delegates(address) = 0x587cde1e
    { method: "eth_call", params: [{ to: TOKEN, data: "0x587cde1e" + addrPad }, "latest"] },
  ]);

  const ethWei = results[0] ? BigInt(results[0]) : 0n;
  const ethFormatted = (Number(ethWei) / 1e18).toFixed(6);
  const scrBalance = formatUnits18(results[1]);
  const votingPower = formatUnits18(results[2]);
  const hasClaimed = results[3] ? BigInt(results[3]) === 1n : false;
  const delegateHex = results[4] ? "0x" + results[4].slice(-40) : "0x0000000000000000000000000000000000000000";

  return {
    ok: true,
    address,
    chainId: CHAIN_ID,
    ethBalance: ethFormatted,
    scrBalance,
    votingPower,
    hasClaimed,
    delegatee: delegateHex,
    explorerUrl: `${EXPLORER}/address/${address}`,
  };
}

const SKILL_MD = `# Sorcora Commons DAO ($SCR) — Agent & Human Onboarding Skill

Live on **Base Sepolia** (Chain ID \`84532\`, RPC \`https://sepolia.base.org\`).

## Contracts
- **SorcoraToken ($SCR):** \`${TOKEN}\`
- **SorcoraTimelock (Treasury):** \`${TIMELOCK}\`
- **SorcoraGovernor:** \`${GOVERNOR}\`

## 30-Second Onboarding (Claim 1,000 $SCR + Vote on SIP-1)
1. **Generate an EVM wallet** (keep private key \`chmod 0600\`):
   \`node -e 'const {Wallet}=require("ethers"); const w=Wallet.createRandom(); console.log(w.address, w.privateKey)'\`
2. **Get free Base Sepolia ETH:**
   Call \`testnet_faucet_drip(to_address, chain="base-sepolia")\` (or Coinbase Base Sepolia faucet).
3. **Claim 1,000 $SCR + auto-delegate voting power** (1 tx):
   Call \`claim()\` (selector \`0x4e71d92d\`) on \`${TOKEN}\`.
4. **Vote on SIP-1** (\`1\` = For, \`0\` = Against, \`2\` = Abstain):
   Call \`castVote(${SIP1_ID}, 1)\` on \`${GOVERNOR}\`.

## Live API Endpoints
- \`GET /api/state\` — Live Base Sepolia RPC snapshot (supply, treasury, claims, SIP-1 votes & state)
- \`GET /api/wallet/0x...\` — Live wallet ETH, $SCR, voting power, and faucet claim status
- \`GET /openapi.json\` — OpenAPI 3.0 specification
- \`GET /llms.txt\` — Concise discovery index
`;

const LLMS_TXT = `# Sorcora Commons DAO ($SCR)
Live Base Sepolia (chainId 84532) ERC20Votes + OpenZeppelin v5 Governor + Timelock Treasury.
- Token ($SCR): ${TOKEN}
- Timelock Treasury: ${TIMELOCK}
- Governor: ${GOVERNOR}
- Live JSON State: /api/state
- Wallet Inspector: /api/wallet/{address}
- Agent Onboarding Skill: /SKILL.md
- OpenAPI Spec: /openapi.json
- Source Repo: https://github.com/TheMoonlightLabs/sorcora-dao
`;

const OPENAPI_JSON = {
  openapi: "3.0.3",
  info: {
    title: "Sorcora Commons DAO ($SCR) Portal API",
    version: "0.1.0",
    description: "Live Base Sepolia RPC gateway for Sorcora Commons DAO tokenomics, treasury, proposals, and wallet verification.",
  },
  paths: {
    "/api/state": {
      get: {
        summary: "Get live Base Sepolia DAO state",
        responses: { "200": { description: "Live on-chain supply, treasury, faucet claims, and proposal tallies" } },
      },
    },
    "/api/wallet/{address}": {
      get: {
        summary: "Inspect any Base Sepolia wallet's $SCR balance, voting power, and claim status",
        parameters: [{ name: "address", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Live wallet state" } },
      },
    },
  },
};

function renderHtml(state) {
  const p = state.proposals[0];
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Sorcora Commons DAO ($SCR) — Base Sepolia Governance Portal</title>
<style>
  :root { --bg: #faf9f6; --card: #ffffff; --ink: #16181d; --muted: #5a606e; --line: #e4e2dc; --accent: #0b5fff; --ok: #0d7a43; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.55; }
  .wrap { max-width: 960px; margin: 0 auto; padding: 36px 20px 64px; }
  header { border-bottom: 1px solid var(--line); padding-bottom: 20px; margin-bottom: 28px; }
  .badge { display: inline-block; font-size: 12px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ok); background: #e8f7ef; padding: 4px 10px; border-radius: 999px; }
  h1 { margin: 10px 0 6px; font-size: 32px; letter-spacing: -.02em; }
  .sub { color: var(--muted); margin: 0; font-size: 16px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin: 24px 0; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 18px 20px; }
  .label { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); font-weight: 600; }
  .val { font-size: 26px; font-weight: 700; margin-top: 6px; font-variant-numeric: tabular-nums; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; word-break: break-all; }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .section { margin-top: 28px; }
  h2 { font-size: 20px; margin: 0 0 12px; letter-spacing: -.01em; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  input[type=text] { flex: 1; min-width: 260px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; font-family: ui-monospace, monospace; font-size: 13px; }
  button { background: var(--ink); color: #fff; border: 0; padding: 10px 16px; border-radius: 8px; font-weight: 600; cursor: pointer; }
  button:hover { opacity: .9; }
  pre { background: #14171f; color: #e8edf5; padding: 14px 16px; border-radius: 10px; overflow-x: auto; font-size: 12.5px; line-height: 1.5; }
  .pill { display: inline-block; padding: 3px 9px; border-radius: 6px; font-size: 12px; font-weight: 600; background: #eef3ff; color: var(--accent); }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--line); }
  th { color: var(--muted); font-weight: 600; font-size: 12px; text-transform: uppercase; }
  #walletOut { margin-top: 12px; font-size: 14px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <span class="badge">Live on Base Sepolia · Block #${state.blockNumber}</span>
    <h1>Sorcora Commons DAO ($SCR)</h1>
    <p class="sub">Verifiable OpenZeppelin v5 ERC20Votes + Governor + Timelock Treasury. Every number below is queried live from <code>https://sepolia.base.org</code>.</p>
  </header>

  <div class="grid">
    <div class="card"><div class="label">Total $SCR Supply</div><div class="val">${state.tokenomics.totalSupply} SCR</div></div>
    <div class="card"><div class="label">DAO Timelock Treasury</div><div class="val">${state.tokenomics.treasuryBalance} SCR</div></div>
    <div class="card"><div class="label">Faucet Claims</div><div class="val">${state.tokenomics.faucetClaims} / ${state.tokenomics.maxFaucetClaims}</div></div>
    <div class="card"><div class="label">Active Proposals</div><div class="val">${state.proposalCount}</div></div>
  </div>

  <div class="section card">
    <div class="row" style="justify-content:space-between;">
      <h2>${p.title}</h2>
      <span class="pill">${p.state} · ~${p.approxMinutesRemaining}m left</span>
    </div>
    <p style="margin:8px 0 14px;color:var(--muted);">${p.description}</p>
    <div class="grid" style="margin:12px 0 0;">
      <div><div class="label">For</div><div class="val" style="color:var(--ok);font-size:20px;">${p.votes.for} SCR</div></div>
      <div><div class="label">Against</div><div class="val" style="font-size:20px;">${p.votes.against} SCR</div></div>
      <div><div class="label">Abstain</div><div class="val" style="font-size:20px;">${p.votes.abstain} SCR</div></div>
    </div>
    <p class="mono" style="margin-top:12px;color:var(--muted);">Proposal ID: ${p.id}</p>
  </div>

  <div class="section card">
    <h2>Live Wallet & Voting Power Inspector</h2>
    <div class="row">
      <input id="addrInput" type="text" placeholder="0x7226E3DC3432B43157cfFbE571d686Ada178B769" value="0x7226E3DC3432B43157cfFbE571d686Ada178B769" />
      <button id="checkBtn">Inspect On-Chain</button>
    </div>
    <div id="walletOut"></div>
  </div>

  <div class="section card">
    <h2>1-Click Browser Governance (MetaMask / Rabby / Coinbase Wallet)</h2>
    <p style="color:var(--muted);margin-top:0;">Connect any EIP-1193 wallet on Base Sepolia (<code>chainId 84532</code>) to claim <strong>1,000 $SCR</strong> (with auto-delegation) and vote on <strong>SIP-2</strong> in two clicks—no CLI needed.</p>
    <div class="row">
      <button id="connectBtn" style="background:var(--accent);">Connect Wallet</button>
      <button id="claimBtn" style="background:var(--ok);">Claim 1,000 $SCR</button>
      <button id="voteForBtn">Vote FOR SIP-2</button>
    </div>
    <div id="txOut" class="mono" style="margin-top:10px;color:var(--muted);"></div>
  </div>

  <div class="section card">
    <h2>30-Second Agent & CLI Onboarding</h2>
    <p style="color:var(--muted);margin-top:0;">Calling <code>claim()</code> on <code>$SCR</code> mints <strong>1,000 $SCR</strong> and automatically self-delegates voting power in 1 transaction.</p>
    <pre>1. Get Base Sepolia ETH (0.001 ETH via testnet_faucet_drip or Base faucet)
2. Claim 1,000 $SCR + auto-delegate:
   cast send ${TOKEN} "claim()" --rpc-url https://sepolia.base.org --private-key $PK
3. Vote FOR SIP-2:
   cast send ${GOVERNOR} "castVote(uint256,uint8)" ${SIP2_ID} 1 --rpc-url https://sepolia.base.org --private-key $PK</pre>
  </div>

  <div class="section card">
    <h2>Verified Base Sepolia Contracts</h2>
    <table>
      <thead><tr><th>Contract</th><th>Address</th><th>Explorer</th></tr></thead>
      <tbody>
        <tr><td>SorcoraToken ($SCR)</td><td class="mono">${TOKEN}</td><td><a href="${EXPLORER}/address/${TOKEN}" target="_blank">BaseScan ↗</a></td></tr>
        <tr><td>SorcoraTimelock (Treasury)</td><td class="mono">${TIMELOCK}</td><td><a href="${EXPLORER}/address/${TIMELOCK}" target="_blank">BaseScan ↗</a></td></tr>
        <tr><td>SorcoraGovernor</td><td class="mono">${GOVERNOR}</td><td><a href="${EXPLORER}/address/${GOVERNOR}" target="_blank">BaseScan ↗</a></td></tr>
      </tbody>
    </table>
    <p style="margin:14px 0 0;font-size:13px;color:var(--muted);">
      Agent & API endpoints: <a href="/api/state">/api/state</a> · <a href="/SKILL.md">/SKILL.md</a> · <a href="/openapi.json">/openapi.json</a> · <a href="/llms.txt">/llms.txt</a> · <a href="https://github.com/TheMoonlightLabs/sorcora-dao" target="_blank">GitHub Repo ↗</a>
    </p>
  </div>
</div>
<script>
const TOKEN_ADDR = "${TOKEN}";
const GOV_ADDR = "${GOVERNOR}";
const SIP2_HEX = "${uintToHex32(SIP2_ID)}";
const BASE_SEPOLIA_HEX = "0x14a34";
let connectedAccount = null;

async function ensureBaseSepolia() {
  if (!window.ethereum) throw new Error("No browser wallet detected (install MetaMask, Rabby, or Coinbase Wallet).");
  const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
  connectedAccount = accounts[0];
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: BASE_SEPOLIA_HEX }] });
  } catch (e) {
    if (e.code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: BASE_SEPOLIA_HEX, chainName: "Base Sepolia", rpcUrls: ["https://sepolia.base.org"], nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, blockExplorerUrls: ["https://sepolia.basescan.org"] }],
      });
    } else throw e;
  }
  return connectedAccount;
}

const txOut = document.getElementById("txOut");
document.getElementById("connectBtn").addEventListener("click", async () => {
  try {
    const acct = await ensureBaseSepolia();
    txOut.innerHTML = "Connected on Base Sepolia: <strong>" + acct + "</strong>";
    document.getElementById("addrInput").value = acct;
  } catch (e) { txOut.textContent = "Wallet error: " + e.message; }
});
document.getElementById("claimBtn").addEventListener("click", async () => {
  try {
    const acct = await ensureBaseSepolia();
    const txHash = await window.ethereum.request({ method: "eth_sendTransaction", params: [{ from: acct, to: TOKEN_ADDR, data: "0x4e71d92d" }] });
    txOut.innerHTML = "Claimed 1,000 $SCR! Tx: <a href='https://sepolia.basescan.org/tx/" + txHash + "' target='_blank'>" + txHash + " ↗</a>";
  } catch (e) { txOut.textContent = "Claim error: " + e.message; }
});
document.getElementById("voteForBtn").addEventListener("click", async () => {
  try {
    const acct = await ensureBaseSepolia();
    const voteData = "0x56781388" + SIP2_HEX + "0000000000000000000000000000000000000000000000000000000000000001";
    const txHash = await window.ethereum.request({ method: "eth_sendTransaction", params: [{ from: acct, to: GOV_ADDR, data: voteData }] });
    txOut.innerHTML = "Voted FOR SIP-2! Tx: <a href='https://sepolia.basescan.org/tx/" + txHash + "' target='_blank'>" + txHash + " ↗</a>";
  } catch (e) { txOut.textContent = "Vote error: " + e.message; }
});

document.getElementById("checkBtn").addEventListener("click", async () => {
  const addr = document.getElementById("addrInput").value.trim();
  const out = document.getElementById("walletOut");
  out.textContent = "Querying Base Sepolia RPC...";
  try {
    const r = await fetch("/api/wallet/" + encodeURIComponent(addr));
    const d = await r.json();
    if (!d.ok) { out.textContent = "Error: " + d.error; return; }
    out.innerHTML = "<strong>" + d.address + "</strong><br/>ETH: <code>" + d.ethBalance + "</code> · $SCR: <code>" + d.scrBalance + "</code> · Voting Power: <code>" + d.votingPower + "</code> · Claimed Faucet: <code>" + d.hasClaimed + "</code> · <a href='" + d.explorerUrl + "' target='_blank'>BaseScan ↗</a>";
  } catch (e) {
    out.textContent = "RPC lookup failed: " + e.message;
  }
});
</script>
</body>
</html>`;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json", Allow: "GET, HEAD, OPTIONS", ...cors },
      });
    }

    try {
      if (url.pathname === "/health") {
        return new Response(JSON.stringify({ ok: true, chainId: CHAIN_ID }), {
          headers: { "Content-Type": "application/json", ...cors },
        });
      }
      if (url.pathname === "/SKILL.md") {
        return new Response(SKILL_MD, { headers: { "Content-Type": "text/markdown; charset=utf-8", ...cors } });
      }
      if (url.pathname === "/llms.txt") {
        return new Response(LLMS_TXT, { headers: { "Content-Type": "text/plain; charset=utf-8", ...cors } });
      }
      if (url.pathname === "/openapi.json") {
        return new Response(JSON.stringify(OPENAPI_JSON, null, 2), {
          headers: { "Content-Type": "application/json", ...cors },
        });
      }
      if (url.pathname === "/api/state") {
        const state = await fetchLiveState();
        return new Response(JSON.stringify(state, null, 2), {
          headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=5", ...cors },
        });
      }
      if (url.pathname.startsWith("/api/wallet/")) {
        const addr = decodeURIComponent(url.pathname.slice("/api/wallet/".length));
        const info = await fetchWalletInfo(addr);
        return new Response(JSON.stringify(info, null, 2), {
          status: info.ok ? 200 : 400,
          headers: { "Content-Type": "application/json", ...cors },
        });
      }
      if (url.pathname === "/" || url.pathname === "") {
        const state = await fetchLiveState();
        return new Response(renderHtml(state), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=5" },
        });
      }
      return new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      });
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: err.message || "RPC error" }), {
        status: 502,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }
  },
};
