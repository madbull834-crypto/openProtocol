export function shortAddress(value?: string) {
  return value ? `${value.slice(0, 6)}…${value.slice(-4)}` : "—";
}

// BSC mainnet's configured payment token uses 18 decimals. Keep the production-safe
// default at 18 so an omitted build variable can never inflate displayed amounts by 10^12.
export const tokenDecimals = Number(import.meta.env.VITE_TOKEN_DECIMALS ?? 18);
if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 36) {
  throw new Error("VITE_TOKEN_DECIMALS must be an integer from 0 to 36");
}
export const tokenUnit = 10n ** BigInt(tokenDecimals);

export function formatToken(value?: bigint, decimals = tokenDecimals) {
  if (value === undefined) return "—";
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const fraction = (value % base).toString().padStart(decimals, "0").slice(0, 2);
  return `${whole.toLocaleString()}${fraction === "00" ? "" : `.${fraction}`}`;
}

/**
 * Public 6-digit member code derived from the sequential on-chain member ID.
 *
 * The contract numbers members 1, 2, 3…; this shuffles that into a
 * random-looking code in 100000–999999. A 4-round Feistel network over 20 bits
 * is a bijection, and "cycle walking" keeps re-applying it until the result
 * falls inside the 900,000-code range, which keeps it a bijection on that
 * range. So every ID up to 900,000 gets a different code, the same ID always
 * gets the same code, and neighbouring IDs share no visible pattern.
 * Display only: the contract still uses the real ID.
 */
const CODE_SPACE = 900_000;
const CODE_FLOOR = 100_000;
const HALF_BITS = 10;
const HALF_MASK = (1 << HALF_BITS) - 1;
const ROUND_KEYS = [0x5bd1e995, 0x27d4eb2f, 0x165667b1, 0x9e3779b1];

function roundFn(half: number, key: number) {
  let h = Math.imul(half ^ key, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h & HALF_MASK;
}

function feistel(value: number) {
  let left = value >>> HALF_BITS;
  let right = value & HALF_MASK;
  for (const key of ROUND_KEYS) {
    const next = left ^ roundFn(right, key);
    left = right;
    right = next;
  }
  return (left << HALF_BITS) | right;
}

export function memberCode(id?: bigint | number | string | null) {
  if (id === undefined || id === null || id === "") return "—";
  let value: bigint;
  try { value = BigInt(id); } catch { return "—"; }
  if (value <= 0n || value > BigInt(CODE_SPACE)) return value > 0n ? value.toString() : "—";
  let code = Number(value) - 1;
  do { code = feistel(code); } while (code >= CODE_SPACE);
  return String(code + CODE_FLOOR);
}
