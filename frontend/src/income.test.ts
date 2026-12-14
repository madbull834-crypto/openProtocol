import { describe, expect, it } from "vitest";
import { incomeName, incomeStreams } from "./income";

describe("income labels", () => {
  it("labels both V-tier royalty streams", () => {
    expect(incomeName("FIVE_STAR_ROYALTY")).toBe("V5 royalty");
    expect(incomeName("STAR_CLUB_ROYALTY")).toBe("V1–V4 royalty");
    expect(incomeStreams.find((stream) => stream.reason === "STAR_CLUB_ROYALTY")?.note)
      .toContain("3% of every withdrawal");
    expect(incomeName("SINGLE_LEG_INCOME")).toBe("Single-Leg income");
  });
});
