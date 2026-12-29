import { describe, expect, it } from "vitest";
import { TOOL_DEFINITIONS, runTool } from "../tools";
import { loadLeague } from "../league";
import { findFixes } from "../fixes";
import { isNotChecked, judge, toTradeState } from "../trade";
import { parseTradeUrl } from "@/lib/tradeUrl";

const league = loadLeague();
const run = (name: string, input: unknown) => {
  const r = runTool(name, input, league);
  return { ...r, json: JSON.parse(r.content) };
};
/** Any player who is the only one with this last name on an active roster, taken from the data so a refresh does not break the test. */
const active = Object.values(league.capSheets).flatMap((s) =>
  s.players.filter((p) => p.contractType !== "dead").map((p) => ({ team: s.team, name: p.name, id: p.playerId })),
);

describe("check_trade", () => {
  it("returns the engine's own verdict, and a link that opens the same trade", () => {
    const { call, json } = run("check_trade", { side_1: { players: ["Austin Reaves"] }, side_2: { players: ["Zach LaVine"] } });
    if (call.view.kind !== "trade") throw new Error("no trade card");
    const { url, verdict } = call.view.trade;
    const fromLink = parseTradeUrl(new URLSearchParams(url.split("?")[1]));
    expect(judge(fromLink, league)).toEqual(verdict);
    expect(json.verdict).toBe(verdict.legal ? "legal" : "not legal");
    expect(json.data_as_of).toBe(league.dataDate);
  });

  it("sends every rule line to the model exactly once", () => {
    const { call, json } = run("check_trade", { side_1: { players: ["Zach LaVine"], first_round_picks: [2027, 2028] }, side_2: { players: ["Luka Doncic"] } });
    if (call.view.kind !== "trade") throw new Error("no trade card");
    const sent = [...json.failed, ...json.flagged, ...json.not_checked, ...json.passed, ...json.other_lines];
    expect(sent).toHaveLength(call.view.trade.verdict.checks.length);
    expect(json.verdict).toBe("not legal");
    expect(json.failed.map((c: { rule: string }) => c.rule)).toContain("stepien");
  });

  it("gives the distance to the aprons after the trade, as the engine counts it", () => {
    // Reaves for LaVine hard-caps the Lakers, so the engine prints their room under the first apron.
    const { call, json } = run("check_trade", { side_1: { players: ["Austin Reaves"] }, side_2: { players: ["Zach LaVine"] } });
    if (call.view.kind !== "trade") throw new Error("no trade card");
    const line = call.view.trade.verdict.checks.find((c) => c.id === "hard-cap-trigger" || /hard cap/i.test(c.headline) && c.status === "warning")!;
    const headroom = /leaving (\$[\d,]+)/.exec(line.detail)![1];
    expect(json.side_1.after_the_trade.first_apron).toBe(`${headroom} under`);
  });

  it("refuses a player on another team and says where they are", () => {
    const { isError, json } = run("check_trade", { side_1: { team: "CHI", players: ["Zach LaVine"] }, side_2: { team: "LAL", players: ["Austin Reaves"] } });
    expect(isError).toBe(true);
    expect(json.error).toContain("SAC");
  });

  it("refuses a name that fits several players and lists them", () => {
    const { isError, json } = run("check_trade", { side_1: { players: ["Williams"] }, side_2: { players: ["Austin Reaves"] } });
    expect(isError).toBe(true);
    expect(json.error).toMatch(/fits \d+ players/);
    expect(json.error).toContain("Jalen Williams");
    expect(json.error).toContain("Jaylin Williams");
  });

  it("refuses an unknown name, a pick year it can't check and one team on both sides", () => {
    const err = (side_1: unknown, side_2: unknown) => run("check_trade", { side_1, side_2 }).json.error;
    expect(err({ players: ["Zack LaVine"] }, { players: ["Austin Reaves"] })).toContain("Zach LaVine (SAC");
    expect(err({ players: ["Zach LaVine"], first_round_picks: [2036] }, { players: ["Austin Reaves"] })).toContain("2036");
    expect(err({ players: ["Luka Doncic"] }, { players: ["Austin Reaves"] })).toContain("two teams");
    expect(err({ players: ["Zach LaVine", "Luka Doncic"] }, { players: ["Jalen Brunson"] })).toContain("three or more");
  });

  it("finds every active player by full name", () => {
    const lost = active.filter((p) => {
      const s = toTradeState({ team: p.team, players: [p.name], first_round_picks: [], cash: 0 }, { team: p.team === "ATL" ? "BOS" : "ATL", players: [], first_round_picks: [], cash: 0 }, league);
      return "errors" in s || s.give[0] !== p.id;
    });
    expect(active.length).toBeGreaterThan(400);
    expect(lost).toEqual([]);
  });
});

describe("find_trade_fixes", () => {
  const illegal = [
    "/trade?a=SAC&b=LAL&give=203897&get=1629029&picksA=2027.2028",
    "/trade?a=SAC&b=NYK&give=1628370&get=1630540",
  ].map((url) => parseTradeUrl(new URLSearchParams(url.split("?")[1])));

  it("returns only trades the engine passes, each with the change it names", () => {
    for (const state of illegal) {
      expect(judge(state, league).legal).toBe(false);
      const { fixes } = findFixes(state, league);
      expect(fixes.length).toBeGreaterThan(0);
      for (const f of fixes) {
        expect(judge(f.state, league).legal, f.change).toBe(true);
        expect(f.state).not.toEqual(state);
      }
    }
  });

  it("offers another pick year for a Stepien failure first", () => {
    expect(findFixes(illegal[0]!, league).fixes[0]!.change).toMatch(/sends its \d{4} first instead of its \d{4} first/);
  });

  it("names what was not checked in a fix and was checked in the trade itself", () => {
    // Raynaud plus a first for nothing. A fix that brings back a player also brings back that team's open checks.
    const { json } = run("find_trade_fixes", { side_1: { team: "SAC", players: ["Maxime Raynaud"], first_round_picks: [2027] }, side_2: { team: "OKC" } });
    const fix = json.fixes.find((f: { change: string }) => f.change.includes("OKC adds"));
    expect(fix.also_not_checked.length).toBeGreaterThan(0);
  });

  it("does not claim more than it tried", () => {
    // Without Markkanen the engine passes this one, but the search never takes out the best-paid player.
    const { json } = run("find_trade_fixes", {
      side_1: { players: ["Jaylin Williams"] },
      side_2: { players: ["Keyonte George", "Lauri Markkanen"], first_round_picks: [2028] },
    });
    expect(json.fixes).toEqual([]);
    expect(json.note).toContain("best-paid");
  });

  it("says that a legal trade needs no fix", () => {
    const { json } = run("find_trade_fixes", { side_1: { players: ["Zach LaVine"] }, side_2: { players: ["Luka Doncic"] } });
    expect(json.fixes).toEqual([]);
    expect(json.note).toContain("already passes");
  });
});

describe("lookups", () => {
  it("reports dead money as dead money", () => {
    const { json } = run("find_players", { names: ["DeMar DeRozan"] });
    expect(json.players[0].matches).toEqual([]);
    expect(json.players[0].dead_money.length).toBeGreaterThan(0);
  });

  it("counts teams over each line the way the cap sheets do", () => {
    const { json } = run("list_teams", {});
    expect(json.teams).toHaveLength(30);
    const over = Object.entries(json.teams_over_each_line).find(([k]) => k.startsWith("second apron"))![1] as { count: number };
    expect(over.count).toBe(Object.values(league.capSheets).filter((s) => s.status === "second-apron").length);
  });
});

describe("tool input from the model", () => {
  it("comes back as an error when it does not fit the schema or the tool does not exist", () => {
    for (const [name, input] of [["check_trade", {}], ["get_team", { team: "SEA" }], ["constructor", {}], ["find_players", { names: [] }], ["check_trade", null]] as const) {
      expect(run(name, input).isError, name).toBe(true);
    }
  });

  it("can't plant a figure or a date, or crash on a word that JavaScript knows", () => {
    expect(run("find_players", { names: ["LeBron $99,999,999"] }).isError).toBe(true);
    expect(run("check_trade", { side_1: { players: ["LeBron January 5"] }, side_2: { players: ["Luka"] } }).isError).toBe(true);
    for (const word of ["constructor", "__proto__", "toString"]) {
      expect(run("find_players", { names: [word] }).json.players[0].matches, word).toEqual([]);
    }
  });

  it("is described by a schema the API accepts", () => {
    for (const t of TOOL_DEFINITIONS) {
      expect(t.input_schema.type).toBe("object");
      expect(t.input_schema.additionalProperties).toBe(false);
      expect(JSON.stringify(t)).not.toContain("$schema");
    }
  });

  it("puts each description first, the order that the published scores were measured with", () => {
    const later = /[,{]"(?!description")\w+":[^{}]*,"description":/;
    expect(later.test('{"default":[],"description":"x"}')).toBe(true);
    for (const t of TOOL_DEFINITIONS) expect(JSON.stringify(t.input_schema.properties)).not.toMatch(later);
  });
});

describe("rules the engine does not check", () => {
  it("are kept apart from rules that are not in play", () => {
    const check = (headline: string) => isNotChecked({ id: "x", team: "LAL", status: "n/a", headline, detail: "" });
    expect(check("Stepien rule: not checked, LAL's picks are not loaded")).toBe(true);
    expect(check("Stepien rule: no picks in this deal")).toBe(false);
    expect(check("Aggregation: not in play")).toBe(false);
  });
});
