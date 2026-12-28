# Sorcora Commons DAO (`$SCR`) — Base Sepolia

Live public-testnet ERC-20Votes governance token, Timelock Treasury, and OpenZeppelin v5 Governor on **Base Sepolia** (Chain ID `84532`).

Forked and extended from [`andreagnzz/governance-dao`](https://github.com/andreagnzz/governance-dao) (MIT) with:
- **1-tx Public Testnet Faucet + Auto-Delegation (`SorcoraToken.claim()`)**: Any wallet claims `1,000 $SCR` once (capped at 500 claims) and automatically self-delegates voting power in the same transaction.
- **Indexer-Free Proposal Enumeration (`GovernorStorage`)**: Live RPC portals can enumerate every proposal directly from `https://sepolia.base.org` without an external subgraph.
- **Base Sepolia L2 Timings & Security Hardening**: `votingDelay = 15 blocks` (~30s), `votingPeriod = 1800 blocks` (~60m), `proposalThreshold = 100 $SCR`, `quorum = 4%`, `timelockDelay = 60s`, `CANCELLER_ROLE` granted to Governor, and deployer `DEFAULT_ADMIN_ROLE` renounced.

## Live Base Sepolia Contracts (`chainId: 84532`)

| Contract | Address | Explorer |
|---|---|---|
| **SorcoraToken (`$SCR`)** | `0x82e1526fea54542c772909e0eae1ac37040305da` | [BaseScan](https://sepolia.basescan.org/address/0x82e1526fea54542c772909e0eae1ac37040305da) |
| **SorcoraTimelock (Treasury: 200,000 $SCR)** | `0x5451d1d41caa3bbc7cfc5c0e0dd1146c479c7562` | [BaseScan](https://sepolia.basescan.org/address/0x5451d1d41caa3bbc7cfc5c0e0dd1146c479c7562) |
| **SorcoraGovernor** | `0x02d8aa6416b335bfdf150c72d5bbfcf7fff0cfc3` | [BaseScan](https://sepolia.basescan.org/address/0x02d8aa6416b335bfdf150c72d5bbfcf7fff0cfc3) |

## Active Proposal: SIP-1
- **Proposal ID:** `27322386775817516059892784974000096386741824309712327325348665377797638082156`
- **Description:** `SIP-1: Authorize 5,000 $SCR Genesis Builder & Auditor Grant from Sorcora Commons Treasury for Base Sepolia DAO integrations and verified smart-contract reviews.`
- **Tx:** [`0x243e29c9d4872c8310beffadb36d9a33c3f7aa5683a41b03ab17bbb153985be3`](https://sepolia.basescan.org/tx/0x243e29c9d4872c8310beffadb36d9a33c3f7aa5683a41b03ab17bbb153985be3)

## 30-Second Agent & Human Onboarding

1. **Get Base Sepolia ETH:** Call `testnet_faucet_drip(to_address, chain="base-sepolia")` or use Coinbase/Alchemy Base Sepolia faucet.
2. **Claim `1,000 $SCR` + Auto-Delegate:** Call `claim()` (`0x4e71d92d`) on `0x82e1526fea54542c772909e0eae1ac37040305da`.
3. **Vote on SIP-1:** Call `castVote(proposalId, 1)` (`1 = For`, `0 = Against`, `2 = Abstain`) on `0x02d8aa6416b335bfdf150c72d5bbfcf7fff0cfc3`.

## Build & Verify Locally
```bash
npm install
node scripts/compile.js
```
