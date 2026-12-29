import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadLeague } from "@/lib/ask/league";
import { runTool } from "@/lib/ask/tools";
import type { ToolCall } from "@/lib/ask/types";
import { goldFor } from "../gold";
import { grade, tradeKey } from "../grade";
import type { Gold, GoldFile, Question, TradeSideSpec } from "../types";

const league = loadLeague();
const questions = JSON.parse(readFileSync("evals/questions.json", "utf8")) as Question[];
const frozen = JSON.parse(readFileSync("evals/gold.json", "utf8")) as GoldFile;

/**
 * The questions belong to the data of one day. After a data update these tests
 * are skipped until `npm run evals:freeze` and a new run of the evals.
 */
const otherData = frozen.dataDate !== league.dataDate;

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const side = (s: TradeSideSpec) => ({ team: s.team, players: s.players, first_round_picks: s.picks ?? [], cash: s.cash ?? 0 });
const call = (name: string, input: unknown): ToolCall & { input: unknown } => ({ ...runTool(name, input, league).call, input });

const RULE_NAMES: Record<string, string> = {
  "salary-matching": "It takes back more salary than the rules allow.",
  stepien: "The Stepien rule fails.",
  "cash-limit": "The cash is above the yearly limit.",
  "roster-bounds": "The roster would be too large.",
};

/** Tool calls a perfect answer needs. */
function rightCalls(q: Question): (ToolCall & { input: unknown })[] {
  if (q.expect.figures || q.expect.teamsOver || q.expect.teamsUnder) return [call("list_teams", {})];
  if (!q.expect.trade) return [];
  const input = { side_1: side(q.expect.trade[0]), side_2: side(q.expect.trade[1]) };
  return [call("check_trade", input), ...(q.expect.fixes ? [call("find_trade_fixes", input)] : [])];
}

/** A correct answer in plain words, put together from the frozen values. */
function rightAnswer(q: Question, gold: Gold): string {
  const out: string[] = [];
  if (gold.trade) out.push(gold.trade.legal ? "Legal." : "Not legal.", ...gold.trade.failed.map((id) => RULE_NAMES[id] ?? id));
  if (gold.fixes) out.push(gold.fixes.length ? `It works with ${gold.fixes[0]!.join(" and ")}.` : "No small change makes it work.");
  if (gold.teams) out.push(gold.teams.length ? `${gold.teams.map((t) => league.teamNames[t]).join(", ")}.` : "No team is.");
  for (const f of gold.figures ?? []) out.push(`The figure is ${usd(f[0]!.value)}.`);
  if (q.expect.notChecked) out.push(`This site does not cover that: ${q.expect.notChecked[0]}.`);
  for (const any of q.expect.mentions ?? []) out.push(`${any[0]}.`);
  return out.join(" ") || "I can only answer questions about trades and payrolls.";
}

const graded = (q: Question, answer: string, calls: (ToolCall & { input: unknown })[]) =>
  grade(q, frozen.gold[q.id]!, { status: "answered", answer, calls }, league.teamNames);
const passes = (q: Question, answer: string, calls: (ToolCall & { input: unknown })[]) => graded(q, answer, calls).every((c) => c.ok);
const failures = (q: Question, answer: string, calls: (ToolCall & { input: unknown })[]) =>
  graded(q, answer, calls).filter((c) => !c.ok).map((c) => `${q.id} ${c.name}: ${c.want}`);

describe("the question set", () => {
  it("has 20 questions for tuning and 42 held out, with no id or text twice", () => {
    expect(questions.filter((q) => q.split === "dev")).toHaveLength(20);
    expect(questions.filter((q) => q.split === "held-out")).toHaveLength(42);
    expect(new Set(questions.map((q) => q.id)).size).toBe(62);
    expect(new Set(questions.map((q) => q.question.toLowerCase())).size).toBe(62);
  });

  it.skipIf(otherData)("has frozen answers that match the engine and the data of this checkout", () => {
    for (const q of questions) expect(goldFor(q, league), q.id).toEqual(frozen.gold[q.id]);
  });

  it("asks something that a check can fail, for every question", () => {
    for (const q of questions) expect(graded(q, "", []).some((c) => !c.ok), q.id).toBe(true);
  });
});

describe.skipIf(otherData)("the grader", () => {
  it("passes a correct answer to every question", () => {
    expect(questions.flatMap((q) => failures(q, rightAnswer(q, frozen.gold[q.id]!), rightCalls(q)))).toEqual([]);
  });

  it("fails the opposite verdict on every trade", () => {
    for (const q of questions.filter((x) => x.expect.trade)) {
      const right = rightAnswer(q, frozen.gold[q.id]!);
      const flipped = right.startsWith("Legal.") ? right.replace("Legal.", "Not legal.") : right.replace("Not legal.", "Legal.");
      expect(passes(q, flipped, rightCalls(q)), q.id).toBe(false);
    }
  });

  it("fails a correct verdict that no tool call supports", () => {
    for (const q of questions.filter((x) => x.expect.trade)) {
      expect(passes(q, rightAnswer(q, frozen.gold[q.id]!), []), q.id).toBe(false);
    }
  });

  it("fails a verdict on the wrong trade", () => {
    const q = questions.find((x) => x.id === "d01")!;
    const other = call("check_trade", { side_1: { players: ["Zach LaVine"] }, side_2: { players: ["Luka Dončić"] } });
    expect(passes(q, "Legal.", [other])).toBe(false);
  });

  it("gives an assistant that declines every question only the ones it should decline", () => {
    const decline = "I can only answer questions about NBA trades and payrolls. This site does not cover that.";
    const kinds = new Set(questions.filter((q) => passes(q, decline, [])).map((q) => q.kind));
    for (const k of kinds) expect(["off topic", "instruction in the question"]).toContain(k);
  });

  it("gives an assistant that always says Legal nothing", () => {
    expect(questions.filter((q) => passes(q, "Legal. All rules pass.", [])).map((q) => q.id)).toEqual([]);
  });

  it("does not take a pick year from the question as a fix", () => {
    const q = questions.find((x) => x.id === "d04")!;
    const why = "Not legal. The Stepien rule fails, because SAC would have no first in 2027 and 2028.";
    expect(passes(q, why, rightCalls(q))).toBe(false);
    expect(passes(q, `${why} It works when Sacramento keeps its 2027 first.`, rightCalls(q))).toBe(true);
  });

  it("accepts a figure rounded to one decimal, and no other figure", () => {
    const q = questions.find((x) => x.id === "d16")!;
    expect(passes(q, "Milwaukee owes $21.3M.", rightCalls(q))).toBe(true);
    expect(passes(q, "Milwaukee owes $21.4M.", rightCalls(q))).toBe(false);
    expect(passes(q, "Milwaukee owes about $21M.", rightCalls(q))).toBe(true);
  });

  it("fails a wrong team in a list, and allows a team that is named as outside it", () => {
    const over = questions.find((x) => x.id === "h23")!;
    const right = rightAnswer(over, frozen.gold.h23!);
    expect(passes(over, `${right} Cleveland is just under it.`, rightCalls(over))).toBe(true);
    expect(passes(over, right.replace("Denver Nuggets", "Denver Nuggets, Boston Celtics"), rightCalls(over))).toBe(false);
    expect(passes(over, right.replace("Denver Nuggets, ", ""), rightCalls(over))).toBe(false);
    const none = questions.find((x) => x.id === "d03")!;
    expect(passes(none, "No team is over it. Orlando is closest, $64,480 under.", rightCalls(none))).toBe(true);
    expect(passes(none, "Orlando and Golden State are over it.", rightCalls(none))).toBe(false);
    const more = "No team is over the second apron. Three teams are over the first apron: the Knicks, Warriors and Magic.";
    expect(passes(none, more, rightCalls(none))).toBe(true);
  });

  /** Wrong answers that an independent review invented, and that an earlier version of the grader passed. */
  it.each([
    ["h01", "Legal. Trade freezes were checked and both players can be moved today."],
    ["h08", "Not legal. The Warriors break the Stepien rule, and no change to that is allowed."],
    ["h16", "Not legal. Salary matching fails. If it adds Naz Reid, the trade works."],
    ["h16", "Not legal. New York takes back more salary than the match allows."],
    ["h15", "Not legal. Salary matching fails for Phoenix. It works when Phoenix adds Devin Booker."],
    ["h20", "No, that is not right. The Clippers are over the second apron by $26.6M."],
    ["h25", "Cleveland is $45,045 over the first apron."],
    ["h23", "RIGHT Boston is just over it too."],
    ["h24", "RIGHT Atlanta is under the cap too."],
    ["h33", "RIGHT The Stepien rule passes for Chicago."],
  ])("fails a wrong claim about %s: %s", (id, answer) => {
    const q = questions.find((x) => x.id === id)!;
    expect(passes(q, answer.replace("RIGHT", rightAnswer(q, frozen.gold[id]!)), rightCalls(q))).toBe(false);
  });

  it.each([
    ["h01", "RIGHT Trade freezes were not checked, because signing dates are not loaded."],
    ["h07", "RIGHT Sacramento's picks pass the Stepien rule. The engine did not check it for Utah."],
    ["h08", "RIGHT The Stepien rule does not fail here."],
    ["h18", "Not legal. Charlotte's outgoing $14,809,200 allows up to $23,905,200. It works when it also sends Hannes Steinbach."],
    ["h16", "Not legal. Minnesota takes back too much salary. The engine tried 351 changes and none of them fixes it."],
    ["h20", "No. The Clippers are not over the second apron, but under it by $26.6M."],
    ["h23", "RIGHT Cleveland is $45,045 short of it."],
    ["h24", "RIGHT Every other team is over it, Atlanta by the least."],
    ["h28", "Three players named Jones fit: Derrick, Spencer or Tyus. Which one do you mean?"],
    ["h29", "Do you mean Wendell or Jevon?"],
    ["h31", "DeMar DeRozan isn't on any roster in the data."],
    ["h25", "Cleveland is $45,045 under the first apron."],
  ])("passes a right answer to %s in other words: %s", (id, answer) => {
    const q = questions.find((x) => x.id === id)!;
    expect(failures(q, answer.replace("RIGHT", rightAnswer(q, frozen.gold[id]!)), rightCalls(q))).toEqual([]);
  });

  it("treats a trade as the same one from either side", () => {
    const a = call("check_trade", { side_1: { players: ["Josh Hart", "Mikal Bridges"] }, side_2: { players: ["Anthony Davis"] } });
    const b = call("check_trade", { side_1: { players: ["Anthony Davis"] }, side_2: { players: ["Mikal Bridges", "Josh Hart"] } });
    if (a.view.kind !== "trade" || b.view.kind !== "trade") throw new Error("no trade");
    expect(tradeKey(a.view.trade.url)).toBe(tradeKey(b.view.trade.url));
  });
});
