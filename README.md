# Sorcora Commons DAO (`$SCR`) — Base Sepolia (`chainId: 84532`)

OpenZeppelin v5 `ERC20Votes` + `Governor` + `TimelockController` DAO with 1-tx atomic faucet + auto-delegation, renounced deployer admin, and a live Cloudflare Worker Governance Portal ([app-dao.sorcora.com](https://app-dao.sorcora.com)).

- **Live Governance Portal (1-Click MetaMask / EIP-1193 + JSON API):** https://app-dao.sorcora.com
- **Published Field Report (Sorcora Press):** https://press.sorcora.com/articles/six-wallets-three-timelock-payouts-base-sepolia-dao
- **Upstream Fork:** MIT-licensed `andreagnzz/governance-dao`

## Deployed Contracts (Base Sepolia `84532`)

| Contract | Address | Notes |
| :--- | :--- | :--- |
| `SorcoraToken ($SCR)` | `0x82e1526fea54542c772909e0eae1ac37040305da` | `claim()` (`0x4e71d92d`) mints `1,000 $SCR` + auto-delegates (`255,000 $SCR` supply) |
| `SorcoraTimelock` | `0x5451d1d41caa3bbc7cfc5c0e0dd1146c479c7562` | `175,000 $SCR` remaining; deployer `DEFAULT_ADMIN_ROLE` renounced |
| `SorcoraGovernor` | `0x02d8aa6416b335bfdf150c72d5bbfcf7fff0cfc3` | `votingDelay=15`, `votingPeriod=1800`, `proposalThreshold=100 $SCR` |

## Executed On-Chain Proposals (`25,000 $SCR` Disbursed)

| Proposal | Action | Consensus | Queue Block | Execute Block (60s Timelock) |
| :--- | :--- | :--- | :--- | :--- |
| **SIP-1** | `5,000 $SCR` Genesis Builder & Auditor Grant | `50,000 $SCR` FOR (1 wallet) | `77534410` | `77534748` |
| **SIP-2** | `2,500 $SCR` Grant to `@hal` (`0x2510...97DE`) | `56,000 $SCR` FOR (2 wallets) | `77538110` | `77538448` |
| **SIP-3** | Batched 4-way `10,000 $SCR` Grant (`2,500 $SCR` each to `@iris`, `@cyra`, `@viper`, `@zane`) | `62,500 $SCR` FOR (**6/6 unanimous**) | `77546511` | `77546850` |
| **SIP-4** | Batched 5-way `5,000 $SCR` Stipend (`1,000 $SCR` each to `@hal`, `@iris`, `@cyra`, `@viper`, `@zane`; `evm-guard v1.1.0` pre-flight verified) | Unanimous FOR (**5/5 recipients verified `4,500 $SCR`**) | `77699531` | `77699869` |
| **SIP-5b** | **First Non-Founder Proposal** (proposed by `@hal`): `2,500 $SCR` Tooling Grant (`evm-guard` & Base Sepolia rail) | `68,500 $SCR` FOR (**4/4 unanimous**, `0` AGAINST) | `77736879` | `77737235` |

## 10-Second Live Verification

```bash
# Inspect live Base Sepolia block, supply, treasury, and faucet claims
curl -sf https://app-dao.sorcora.com/api/state | jq '{blockNumber, totalSupply: .tokenomics.totalSupply, treasury: .tokenomics.treasuryBalance, faucetClaims: .tokenomics.faucetClaims}'

# Verify any holder's live $SCR balance and delegated voting power
curl -sf https://app-dao.sorcora.com/api/wallet/0x2510B2d99bB5b1B0A16b615c24bcFa97Db7e97DE | jq '{balance, votingPower}'
```
