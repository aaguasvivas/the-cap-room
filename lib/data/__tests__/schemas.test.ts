import { describe, expect, it } from "vitest";
import { TradeProposalSchema } from "../schemas";

describe("the request format of POST /api/trade/validate", () => {
  it("reports a list that is too long once, not once per bad entry", () => {
    // Zod before 4.6.6 checked every entry of an oversized list and kept one error for each (GHSA-mrhx-c7xc-m3w5).
    const parsed = TradeProposalSchema.safeParse({
      leagueYear: "2026-27",
      sides: [
        { team: "LAL", playerIds: Array(1000).fill(0) },
        { team: "SAC", playerIds: [] },
      ],
    });
    expect(parsed.error?.issues.map((i) => i.path.join("."))).toEqual(["sides.0.playerIds"]);
  });
});
