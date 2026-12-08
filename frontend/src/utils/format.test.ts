import { describe, expect, it } from "vitest";
import { formatToken, memberCode, shortAddress, tokenUnit } from "./format";

describe("format utilities", () => {
  it("formats USDT at the configured decimals without float precision", () => {
    expect(formatToken(25n * tokenUnit)).toBe("25");
    expect(formatToken(2_512n * tokenUnit / 100n)).toBe("25.12");
    expect(formatToken(6_000_000_000_000_000_000n)).toBe("6");
  });
  it("shortens addresses", () => expect(shortAddress("0x1234567890abcdef")).toBe("0x1234…cdef"));
  it("maps member IDs to unique, stable 6-digit codes", () => {
    const seen = new Set<string>();
    for (let id = 1; id <= 20_000; id++) {
      const code = memberCode(BigInt(id));
      expect(code).toMatch(/^[1-9]\d{5}$/);
      expect(seen.has(code)).toBe(false);
      seen.add(code);
    }
    expect(memberCode(7n)).toBe(memberCode("7"));
    expect(memberCode(1n)).not.toBe("100001");
    expect(memberCode(0n)).toBe("—");
    expect(memberCode(undefined)).toBe("—");
  });
});
