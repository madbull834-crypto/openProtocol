import { config as loadEnv } from "dotenv";
import { getAddress, type Address } from "viem";

// Workspace scripts execute with `backend/` as cwd; load the repository-level
// environment file explicitly so dev, indexer, and compiled builds agree.
loadEnv({ path: new URL("../../.env", import.meta.url), quiet: true });

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function positiveInteger(name: string, fallback?: string): bigint {
  const raw = process.env[name] ?? fallback;
  if (!raw || !/^\d+$/.test(raw) || BigInt(raw) < 0n) throw new Error(`${name} must be a non-negative integer`);
  return BigInt(raw);
}

const chainId = Number(required("INDEXER_CHAIN_ID"));
if (chainId !== 56 && chainId !== 97) throw new Error("INDEXER_CHAIN_ID must be 56 (BSC mainnet) or 97 (BSC testnet)");

export const config = {
  chainId,
  rpcUrl: required("INDEXER_RPC_URL"),
  protocol: getAddress(required("INDEXER_PROTOCOL_ADDRESS")) as Address,
  startBlock: positiveInteger("INDEXER_START_BLOCK"),
  confirmations: positiveInteger("INDEXER_CONFIRMATIONS", "12"),
  batchSize: positiveInteger("INDEXER_BATCH_SIZE", "1500"),
  port: Number(process.env.PORT ?? 4000),
};
