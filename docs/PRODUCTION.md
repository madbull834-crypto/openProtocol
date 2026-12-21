# BSC mainnet and production runbook

The repository contains the deployment and hosting mechanics, but a public financial launch is not safe until every release gate below has real evidence. Never copy testnet addresses or keys into mainnet configuration.

Planned production addresses currently recorded in the environment templates:

- Protocol proxy: `0x2EBC4D4C16F97E8E1ffE88A169836aBe0f9FAbbB` (deployed on BSC mainnet at block `137771188`)
- Current implementation: `0xa8283b5929Da3f27019d965225f6826ab3A4c694`
- Initial upgrade owner: `0x9ee6572EcE42BeD72EA265d3AE46D7c60c0489D0`
- Genesis/root participant: `0x0eaa27CbBC86568D87b5F19F1F07959800a0F5Eb` (EOA)
- Development fund: `0x9171dbB8bDbd71A6744316dffD8a5AB762412a48` (currently an EOA; mainnet deployment remains blocked until this is replaced by a reviewed treasury contract/multisig or the EOA risk is explicitly accepted and the deployment policy is changed)
- Payment token requested for BSC mainnet: Binance-Peg BSC-USD/USDT `0x55d398326f99059fF775485246999027B3197955` (18 decimals)

Mainnet upgrade history:

- On 2026-12-22, the proxy was upgraded in block `140697054` to the sequential Single-Leg basket implementation. Main and Re-entries #1–3 now consume exclusive direct credits in order, Re-entry Levels 1–3 pay 5/14/25 USDT without upline payouts, Main Level 3 uses the 3/0.3 USDT U1/U2 amounts, and existing members migrate lazily without changing completed positions or rewards. [Upgrade transaction](https://bscscan.com/tx/0x0994d6bccdede3174e3258f697e39ec3671217c350055c2b81984d1a0c097394).

- On 2026-12-21, the proxy was upgraded in block `140568751` to execute the approved one-time move of exactly `401.638906846552019419` USDT from the open week 2973 4-Star bucket and `401.638906846552019605` USDT from its 5-Star bucket into the shared pool reserve. Later royalty accrual remained in both buckets, no tokens left the contract, and the operation cannot repeat. [Upgrade transaction](https://bscscan.com/tx/0x4708cdcdd0ac8a6063ae11588e478b5273ff0e0562e2329226daa4d34b6d2314).

- On 2026-12-20, the proxy was upgraded in block `140482943` to enforce the team-based Working Pool capacity and upline spillover rules, including root overflow. [Upgrade transaction](https://bscscan.com/tx/0x515ec002405ec47ad8813db2716bae0182440d564590043b956de5c77c60255c).

- On 2026-12-11, the proxy was upgraded in block `138764161` from implementation `0x5772043Bcc0EE14BAE3bfcE6386408c3488C1403` to `0x5D83A12aDCAF4314bFC3aD0832bB8e832C39f3b3`. The weekly boundary is now Sunday at 11:59 AM IST (06:29 UTC). The operator explicitly waived an independent audit for this upgrade. [Upgrade transaction](https://bscscan.com/tx/0x571e148f420cb92283c375ab62e7d68fe1c448d3b7cc90ca227c356818cf85e8).

## 1. Mandatory release gates

- Obtain written approval for every rule in `REQUIREMENTS.md` and resolve the production-blocking items in `OPEN_QUESTIONS.md`.
- An independent Solidity/UUPS audit remains strongly recommended. The current operator has explicitly elected to proceed without one; this increases the risk of permanent mainnet loss.
- Complete legal, sanctions, privacy, consumer-disclosure and jurisdiction review. Record an internal approval reference.
- The initial upgrade owner is the deployer EOA and the development treasury is a separate EOA, as explicitly selected by the operator. Transfer upgrade ownership to a reviewed multisig/timelock later. Working, Non-Working and club funds remain in the protocol's internal reserves and require no external pool addresses.
- Independently verify the real BSC mainnet payment-token address and decimals. Never use `MockUSDT`.
- Run a funded mainnet-fork rehearsal and a final testnet release candidate.
- Run `npm audit --omit=dev`; resolve every critical/high browser or runtime finding, or obtain a written, scoped security exception proving the vulnerable code is absent from production artifacts.
- The compiled runtime is close to the EIP-170 size limit. Treat any bytecode change as requiring a size check and another audit.

## 2. Contract deployment

Use a controlled workstation or CI environment with protected secrets, not the production web server:

```bash
cp .env.mainnet.example .env.mainnet
set -a
source .env.mainnet
set +a
npm ci
npm test
npm run build
npm run deploy:mainnet -w contracts
```

The mainnet command refuses to deploy unless:

- `MAINNET_DEPLOY_CONFIRM=DEPLOY_OPEN_PROTOCOL_TO_BSC_MAINNET`;
- `PRODUCTION_RULES_APPROVED=true`;
- `AUDIT_REPORT_SHA256` is a 64-character SHA-256;
- `LEGAL_APPROVAL_REFERENCE` is present;
- every custody/authority address is a distinct deployed contract; and
- the deployer is not a treasury recipient or upgrade owner.

The script transfers UUPS ownership to `UPGRADE_OWNER_ADDRESS` immediately and prints the proxy, implementation and deployment block. Save the complete output as a release artifact.

After deployment:

1. Verify the implementation and proxy source on BscScan.
2. Independently compare payment token, five recipient/authority addresses, genesis participant, owner and implementation slot.
3. Submit a small controlled registration and claim; reconcile token balances and emitted events.
4. Do not announce the address until two reviewers sign the verification record.

## 3. Production application configuration

Create the server-only runtime file:

```bash
cp .env.production.example .env.production
```

Set the mainnet proxy and its deployment block in both frontend and indexer fields. `DATABASE_URL` must use hostname `postgres` for the provided Compose stack. Use independent authenticated RPC endpoints for the frontend and indexer when possible.

Validate before building:

```bash
npm run production:check
```

The check rejects chain IDs other than 56, mismatched proxy addresses, a test faucet token, insecure RPC URLs, missing deployment block and default database credentials.

## 4. Start the production stack

Install Docker Engine with the Compose plugin, then run:

```bash
docker compose --env-file .env.production -f deploy/docker-compose.production.yml config
npm run production:up
docker compose --env-file .env.production -f deploy/docker-compose.production.yml ps
```

The stack provides:

- private PostgreSQL storage (not published to the host);
- a one-shot Prisma migration gate;
- one API process with `/health` and database-aware `/ready` endpoints;
- one continuously supervised indexer protected by a PostgreSQL advisory lock; and
- an Nginx static frontend on `127.0.0.1:8080`.

Terminate HTTPS in front of port 8080. Do not expose PostgreSQL or the API container directly to the internet.

## 5. Initial indexing and monitoring

The indexer begins at `INDEXER_START_BLOCK` and stores finalized events only. Initial synchronization can take time. Before launch, confirm:

- `/ready` returns the expected chain ID and a non-null checkpoint;
- the checkpoint remains within the configured confirmation lag of BSC head;
- member totals and claim totals reconcile with direct on-chain reads;
- only one indexer holds the database lock; and
- RPC throttling/retry logs remain within operational limits.

Alert on API readiness failures, indexer checkpoint lag, repeated RPC errors, container restarts, PostgreSQL disk usage and backup failures.

## 6. Backups and recovery

- Take encrypted daily PostgreSQL backups and regularly test restoration.
- Retain deployment output, verified source, audit hash, initializer values and multisig transaction records outside the server.
- The database is a read model and can be rebuilt from the deployment block. Never alter on-chain truth to match a database.
- For an API/indexer incident, stop the indexer, restore or recreate the database, apply migrations, then replay from the deployment block.

## 7. Upgrades

Every upgrade requires a new audit and storage-layout validation. Prepare, but do not execute, a multisig transaction with:

```bash
npm run validate-upgrade:mainnet -w contracts
npm run prepare-upgrade:mainnet -w contracts
# After independently verifying the prepared implementation:
npm run execute-upgrade:mainnet -w contracts
```

`prepare-upgrade:mainnet` deploys the implementation and prints Safe-compatible `upgradeToAndCall` calldata. Independently verify the new implementation before the upgrade-owner multisig executes it. Re-run `verify-upgrade:mainnet` after execution and archive the result.

If the operator explicitly elects to proceed without an audit, set `MAINNET_AUDIT_WAIVER=I_ACCEPT_UNAUDITED_MAINNET_UPGRADE_RISK` instead of inventing an audit hash. The preparation output records this exception. This waiver does not replace storage validation, implementation verification, or the separate owner authorization required to upgrade the proxy.

## 8. Rollback and incident boundaries

- Frontend/API/indexer: roll back to a previous reviewed image if database compatibility permits.
- Database: restore a tested backup or replay from chain.
- Smart contract: a UUPS upgrade is not an ordinary rollback. A corrective implementation must be independently audited and approved by the multisig.
- Pause functionality does not exist. The incident plan must account for the inability to pause registrations or claims.
