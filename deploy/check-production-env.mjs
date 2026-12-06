import { config as loadEnv } from "dotenv";
import { isAddress } from "ethers";

const envFile = process.env.PRODUCTION_ENV_FILE ?? ".env.production";
loadEnv({ path: envFile, quiet: true });

const errors = [];
const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) errors.push(`${name} is required`);
  return value ?? "";
};
const address = (name) => {
  const value = required(name);
  if (value && !isAddress(value)) errors.push(`${name} is not a valid EVM address`);
  return value.toLowerCase();
};

if (required("NODE_ENV") !== "production") errors.push("NODE_ENV must be production");
if (required("VITE_CHAIN_ID") !== "56") errors.push("VITE_CHAIN_ID must be 56");
if (required("INDEXER_CHAIN_ID") !== "56") errors.push("INDEXER_CHAIN_ID must be 56");
if (required("VITE_TOKEN_DECIMALS") !== "18") errors.push("VITE_TOKEN_DECIMALS must be 18 for BSC mainnet USDT/BSC-USD");
const frontendProxy = address("VITE_PROTOCOL_ADDRESS");
const indexerProxy = address("INDEXER_PROTOCOL_ADDRESS");
if (frontendProxy && indexerProxy && frontendProxy !== indexerProxy) errors.push("Frontend and indexer proxy addresses do not match");
address("VITE_GENESIS_SPONSOR");
for (const name of ["VITE_RPC_URL", "INDEXER_RPC_URL"]) {
  const value = required(name);
  if (value && !/^https:\/\//i.test(value)) errors.push(`${name} must use HTTPS`);
}
if (process.env.VITE_TEST_TOKEN_ADDRESS?.trim()) errors.push("VITE_TEST_TOKEN_ADDRESS must be empty on mainnet");
if (!/^\d+$/.test(required("INDEXER_START_BLOCK"))) errors.push("INDEXER_START_BLOCK must be a block number");
const databaseUrl = required("DATABASE_URL");
if (/localhost|127\.0\.0\.1/i.test(databaseUrl)) errors.push("DATABASE_URL must not use localhost inside production containers");
if (/openprotocol:openprotocol@/i.test(databaseUrl) || /REPLACE_WITH/i.test(databaseUrl)) errors.push("Replace the default database password");
if (/REPLACE_WITH/i.test(required("POSTGRES_PASSWORD"))) errors.push("Replace POSTGRES_PASSWORD");

if (errors.length) {
  console.error(`Production configuration is not ready (${envFile}):\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
console.log(`Production configuration passed: ${envFile}`);
