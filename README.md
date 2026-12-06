# Open Protocol

Upgradeable BNB Smart Chain implementation derived from the supplied Community Funding Protocol specification. Read [REQUIREMENTS.md](./REQUIREMENTS.md), [OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md), and [docs/PRODUCTION.md](./docs/PRODUCTION.md) before any public deployment.

## What is implemented

- UUPS-upgradeable Solidity participation contract for BSC/BEP-20 USDT, with owner-restricted implementation upgrades.
- Exact $30 accounting: $15 Working Matrix, $9 Single-Leg reserve, $5 Non-Working reserve, $1 Weekly Superstar fund.
- Sponsor graph, breadth-first binary matrix, direct/upline rewards, automatic levels and re-entry, ranks, weekly competition, and claims.
- Withdrawal settlement at 80% user / 15% weekly star-club royalty (3% accumulated for each of the 1–5 Star clubs) / 5% development.
- Premium React wallet UI with BSC validation, exact approval, registration, on-chain dashboard reads, referral links, and explorer receipts.
- Read-only Fastify/Prisma event indexer with finality lag, idempotent logs, checkpoints, replay, and reorg rewind.
- Contract, frontend utility, and indexer-boundary tests.

Mainnet tooling is deliberately gated by written rules approval, an independent audit-report hash, legal approval reference, reviewed custody contracts, and an explicit deployment confirmation. Adding values to those gates is an operational attestation, not a substitute for the underlying reviews.

## Requirements

- Node.js 20+
- npm 10+
- PostgreSQL 15+ (or Docker)

## Local setup

```bash
cp .env.example .env
npm install
npm test
npm run build
```

For the database:

```bash
docker compose up -d postgres
npm run db:migrate -w backend
npm run indexer -w backend
npm run dev -w backend
```

For the web app:

```bash
npm run dev -w frontend
```

Set `VITE_PROTOCOL_ADDRESS` and `VITE_RPC_URL`. `VITE_WALLETCONNECT_PROJECT_ID` is optional: when omitted, the frontend enables EIP-6963 multi-provider discovery plus a generic EIP-1193 injected connector. This supports SafePal, MetaMask, Trust Wallet, Rabby, Binance Wallet, and other compatible EVM wallets when installed or opened through their mobile DApp browser. Set a real Reown project ID only if connections from ordinary mobile Safari/Chrome are required. The frontend reads the USDT token address directly from the deployed protocol contract, avoiding a second address that could drift out of sync. Without a valid protocol address, the UI deliberately shows a setup state instead of mock production metrics.

On BSC testnet, set `VITE_TEST_TOKEN_ADDRESS` to the deployed `MockUSDT` address to show a test-only faucet on the participation page. It mints 1,000 valueless MockUSDT to the connected wallet and is never shown on mainnet or for a different payment token.

## Contract deployment

For testnet-only validation, deploy the included 6-decimal mock USDT first:

```bash
npm run deploy:mock-usdt:testnet -w contracts
```

The command mints 1,000,000 test USDT to the deployer and prints the `USDT_ADDRESS` value for the protocol configuration. Its `mint` function is intentionally public and must never be used as a production token.

1. Resolve the critical questions in `OPEN_QUESTIONS.md` and select independently reviewed recipient vaults and a multisig upgrade owner. The current testnet configuration may reuse the deployer for validation only; production should separate custody roles.
2. Fund the deployer with BSC testnet BNB.
3. Configure `.env`; never commit the key.
4. Run `npm run deploy:testnet -w contracts`.
5. Independently verify the proxy, implementation, initializer arguments, and upgrade owner, then verify source on BscScan.
6. Copy the proxy address into frontend and indexer environment variables, rebuild, and begin indexing from the deployment block.

Future implementations are deployed with `PROTOCOL_PROXY_ADDRESS=<proxy> npm run upgrade:testnet -w contracts`. The command preserves the proxy address and state, validates storage compatibility, and requires the current proxy owner to sign the upgrade.

For BSC mainnet preparation and production hosting, follow [docs/PRODUCTION.md](./docs/PRODUCTION.md). Do not reuse the testnet `.env`, deployer key, mock token, proxy address, database, or indexer checkpoint.

The deployment script does not deploy placeholder pool vaults. Externally owned accounts should not be used as production pool destinations.

## Current BSC Testnet deployment

| | Address |
|---|---|
| Protocol proxy (use this everywhere) | `0x51Ba3e1dad6Ebe3F36392191D57F31497939A60E` |
| Implementation | `0x533d6B44a8C28A82Fc85aF931B69e927907B001b` |
| Deployment block (`INDEXER_START_BLOCK`) | `145514058` |
| Test USDT | `0x59ab714Eb2ff96869504302e38d5E8459009e84C` |
| Genesis / owner | `0x9ee6572EcE42BeD72EA265d3AE46D7c60c0489D0` |

Fresh deployment on 2026-11-29 with the 30 USDT ticket (15 Working, 5 Non-Working, 9 Single-Leg, 1 Superstar), immediate per-position Working distributions, self-funding Working / Non-Working matrices, the global first-come-first-served Non-Working queue, qualified-member Single-Leg levels and direct-gated Non-Working withdrawals. Set
`PROTOCOL_PROXY_ADDRESS`, `VITE_PROTOCOL_ADDRESS` and `INDEXER_PROTOCOL_ADDRESS` to the proxy and
`INDEXER_START_BLOCK=145514058`. When switching an existing server from a previous proxy, clear the indexed tables before restarting the indexer:

```sql
TRUNCATE "Participant", "Allocation", "RewardCredit", "Claim", "PoolQueue", "ClubRoyalty", "BlockCheckpoint" RESTART IDENTITY;
```

On 2026-12-02, the proxy was upgraded in block `146091100` so a Single-Leg re-entry counts only personal directs added after the re-entry position is created. The original position continues to use the member's full direct count. Existing re-entries establish their baseline immediately before their first post-upgrade direct. [Upgrade transaction](https://testnet.bscscan.com/tx/0x239355bc84e2e2658bc968bdaec68f45f41ddd3f644bda5b65b4656d8d9eb06a).

Later on 2026-12-02, the proxy was upgraded in block `146093270` to add sponsor-paid registration. A registered member can call `registerFor(account)`, pay the complete ticket, and permanently register an unregistered wallet as their direct member. [Upgrade transaction](https://testnet.bscscan.com/tx/0xee3492e23f7a89ad5a1f38ee6e18d5ade4380e08602e7a3770317c227a6b5db2).

### Previous proxy history (`0xaDcA8CcdC6B8C945F0bB3aE86f347ef23C569205`)

On 2026-11-25, this proxy was upgraded in block `144745365` to accept unlimited qualifying entries at each Working level and unlock the next level as soon as its upgrade is fully funded. Levels 2–14 advance on their second paid entry. [Upgrade transaction](https://testnet.bscscan.com/tx/0x32036bfa0a3a332936192d180b31bfd7052d620e4be200e85c2aa290db466dd5).

On 2026-11-26, the proxy was upgraded in block `144938520`. Single-Leg Level 2 requires 40 global positions after the member. Level 3 requires 35 positions that have reached Level 2. On the original position, 9 USDT of the 35 USDT Level 3 reward funds re-entry and 26 USDT is credited to the member. [Upgrade transaction](https://testnet.bscscan.com/tx/0x941341ccb7c6102d99cb6a13dab363374874aa82c348a53ed9f387b33edc5758).

On 2026-11-29, the proxy was upgraded in block `145507046` to add the Unranked basket and weekly 1–5 Star Club accounting. Members with 1–3 directs receive no club allocation; 27 legacy members were migrated before weekly funding began. [Upgrade transaction](https://testnet.bscscan.com/tx/0x618af089b9b316526eb926d2e87681c13134068560ed12b27404b40e0a23cbeb).

### Previous proxy history (`0x0f89BF511e1e67fC842ed3967D81E824d3f96E72`)

The implementation was upgraded on 2026-11-24 in block `144642585` to make Working Level 2 use four paid positions: positions 1–2 fund the Level 3 auto-upgrade and positions 3–4 fund distribution. Upgrade transaction: `0x37f24cd3612c847f1a3edf5c7e1d5d723374577d2084c9a9ecc050506476b7ee`.

The implementation was upgraded again on 2026-11-25 in block `144645596` to require 25 global Single-Leg positions after a member, plus two personal directs, for Level 2. Upgrade transaction: `0xe3987a01295f7897abfac85674817b1a973c5312f2e2aaba6aee5f835d83a259`.

The implementation was upgraded on 2026-11-25 in block `144705863` so Working Level 2 position 3 immediately queues the member's 12 USDT share, and position 4 queues the second 12 USDT share. Upgrade transaction: `0x038ff5bd2d01f2d05789eb6a19cec5376e010a6714b42d2dc93dc643dce9ce6c`. The already-filled position 3 for member #2 was migrated in transaction `0xa971efe32b58c822650ee83cae72708c4d1be37e4bb80dd85b9b7667745c6f0d`.

The implementation was upgraded on 2026-11-25 in block `144707152` to extend immediate Working distribution to all levels: Levels 2–14 reserve positions 1–2 for the next upgrade and pay every position from 3 onward immediately; Level 15 pays every position immediately because it has no next upgrade. Upgrade transaction: `0xd3dedbda7496cf596361d3fee2145fe3108734ead2e01ffb97112185fbafb194`.

## Verification and security

The contract uses an ERC-1967 UUPS proxy. Only the owner can authorize a compatible implementation upgrade; registration funds cannot be moved through an arbitrary admin call. Use a reviewed multisig and timelock as the production owner. Tests are necessary, not sufficient: commission an independent smart-contract and storage-layout audit and obtain legal review before any mainnet or public financial launch.

## Production operations

- Validate runtime configuration with `npm run production:check`.
- `deploy/docker-compose.production.yml` runs PostgreSQL, migrations, one indexer, the API, and the static frontend.
- Terminate TLS at a managed load balancer or host Nginx and proxy it to `127.0.0.1:8080`.
- Back up PostgreSQL and monitor `/ready`, the indexed checkpoint, RPC health and disk usage.
- Roll back frontend/backend with a previous image. Contract upgrades require a separately audited implementation and multisig transaction.

## Source document caveat

The PDF includes promotional return multipliers and inconsistent tables. This project does not present them as guaranteed returns or convert them into code by assumption.
