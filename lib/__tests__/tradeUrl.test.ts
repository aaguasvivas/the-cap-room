import { describe, expect, it } from "vitest";
import { parseTradeUrl, serializeTradeUrl, tradeUrlFor } from "@/lib/tradeUrl";

const parse = (url: string) => parseTradeUrl(new URLSearchParams(url.split("?")[1] ?? ""));

describe("shared trade links", () => {
  it("still opens a link made before player ids were nba.com ids", () => {
    const s = parse("/trade?a=SAC&b=LAL&give=1628370&get=1629020.lal-hardy");
    expect(s.give).toEqual(["1628370"]);
    expect(s.get).toEqual(["1629020", "1630702"]);
  });

  it("keeps the teams, picks and cash of a link as they are", () => {
    const url = "/trade?a=SAC&b=LAL&give=203897&get=1629029&cashA=50000&picksA=2027.2028";
    expect(serializeTradeUrl(parse(url))).toBe(url);
  });

  it("leaves an id that nobody knows alone, so the ledger can name it", () => {
    expect(parse("/trade?a=OKC&b=LAL&give=okc-oweh").give).toEqual(["okc-oweh"]);
  });
});

describe("where a new trade starts", () => {
  it("starts from the first two teams by name when the link names none", () => {
    expect(parse("/trade")).toMatchObject({ a: "ATL", b: "BOS", give: [], get: [] });
  });

  it("builds a trade around a player from that player's own team", () => {
    expect(parse(tradeUrlFor({ team: "SAC", playerId: "203897" }))).toMatchObject({ a: "SAC", b: "BOS", give: ["203897"] });
  });

  it("never puts one team on both sides", () => {
    expect(parse(tradeUrlFor({ team: "BOS", playerId: "1628369" }))).toMatchObject({ a: "BOS", b: "ATL", give: ["1628369"] });
  });
});
