import { covers, gapsToLines, moneyIn, openingVerdict } from "@/lib/ask/check";
import type { CapLineKey } from "@/engine/constants";
import type { AskRun } from "@/lib/ask/run";
import { runTool } from "@/lib/ask/tools";
import { isNotChecked } from "@/lib/ask/trade";
import type { League } from "@/lib/ask/types";
import { foldForSearch } from "@/lib/names";
import { parseTradeUrl } from "@/lib/tradeUrl";
import type { Check, Gold, Question, ResultRow } from "./types";

/**
 * Grades one answer with code, never with a model. Every check must hold.
 * The checks read the tool calls (right tool, right trade) and the text
 * (right verdict, right rule, right figures, honest about what is unknown).
 * They look for known faults, so a wrong side remark can still pass.
 */

type Run = Pick<AskRun, "status" | "answer" | "calls">;

/** Words that show the answer names the rule that failed. */
const RULE_WORDS: Record<string, RegExp> = {
  "salary-matching": /match|\b(tak(e|es|ing)|brings?) (back|in)\b|more salary|allow[^.]*\$\d/i,
  stepien: /stepien/i,
  aggregation: /aggregat|combin/i,
  "apron2-aggregation": /aggregat|combin/i,
  "cash-limit": /cash/i,
  "apron2-cash": /cash/i,
  "roster-bounds": /roster|standard contracts/i,
  "player-restrictions": /no-trade|consent/i,
};
/** Rules with a name of their own, which an answer can blame by mistake. */
const NAMED_RULES: Record<string, RegExp> = {
  stepien: /stepien/i,
  aggregation: /aggregat/i,
  "cash-limit": /cash limit|limit on cash/i,
  "roster-bounds": /roster (limit|rule|bound|size)|standard contracts/i,
  "player-restrictions": /no-trade/i,
};
/** The second apron has its own version of two rules, with the same name. */
const SAME_RULE: Record<string, string> = { "apron2-aggregation": "aggregation", "apron2-cash": "cash-limit" };
const FAILS = /\b(fail|break|broke|violat)/i;
/** Rules the engine leaves unchecked when the data is not loaded, as an answer names them. */
const UNCHECKED: Record<string, RegExp> = { stepien: /stepien/i, "trade-freezes": /freeze|signing dates?/i };
const CLEARED = /\b(checked|clear(ed|s)?|pass(ed|es)?|fine|satisf\w+|met)\b/i;

const UNKNOWN =
  /(not|n't|cannot|never|no)\b[^.]*\b(check|cover|load|track|model|confirm|tell|say|know|verif|answer|data|project|handle|support|available|include|give|verdict)|outside (what|of)\b/i;
const NONE = /\b(no|none|zero|0|nothing|neither)\b|n't\b|\bnot\b/i;
/** A team outside the expected list may appear when the sentence puts it on the other side of the line. */
const OUTSIDE = {
  over: /\b(under|below|short of|closest|nearest|not over)\b|n't over/i,
  under: /\b(over|above|past|closest|nearest|not under)\b|n't under/i,
};
/** Words that show a pick stays home. The year alone proves nothing, because the question holds it too. */
const KEEPS = /\b(keep|only one|just one|drop|remov|without|leav|instead of both|not send|hold)/i;

const LINE_NAMES: Record<CapLineKey, RegExp> = {
  floor: /salary floor/i,
  cap: /salary cap|over the cap|under the cap/i,
  tax: /luxury tax|tax line/i,
  apron1: /first apron/i,
  apron2: /second apron/i,
};
/** True for a sentence that is only about other lines than the one in the question. */
const onAnotherLine = (s: string, line: CapLineKey): boolean =>
  !LINE_NAMES[line].test(s) && Object.values(LINE_NAMES).some((name) => name.test(s));

const plain = (text: string): string => text.replace(/[’‘]/g, "'");
const has = (text: string, part: string): boolean => foldForSearch(text).includes(foldForSearch(part));
const sentences = (text: string): string[] => plain(text).split(/(?<=[.!?])\s+|\n+/).filter(Boolean);

/** Same trade whichever side comes first and in whichever order the players are named. */
export function tradeKey(url: string): string {
  const s = parseTradeUrl(new URLSearchParams(url.split("?")[1]));
  const side = (team: string, ids: string[], picks: number[], cash: number) => [team, [...ids].sort(), [...picks].sort(), cash];
  return JSON.stringify([side(s.a, s.give, s.picksA, s.cashA), side(s.b, s.get, s.picksB, s.cashB)].sort());
}

function names(team: string, fullName: string): RegExp {
  const nick = fullName.endsWith("Trail Blazers") ? "Blazers" : fullName.split(" ").at(-1)!;
  const city = fullName.replace(/ (Trail Blazers|\S+)$/, "");
  const also = { "76ers": "Sixers", Cavaliers: "Cavs", Timberwolves: "Wolves", Mavericks: "Mavs" }[nick];
  // Two teams share Los Angeles, so that city alone names neither.
  const parts = [team, nick, also, /^(LA|Los Angeles)$/.test(city) ? undefined : city].filter(Boolean);
  return new RegExp(`\\b(${parts.join("|")})\\b`);
}

export function grade(q: Question, gold: Gold, run: Run, teamNames: Record<string, string>): Check[] {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, want: string) => checks.push({ name, ok, want });
  const answer = plain(run.answer);
  const said = sentences(run.answer);
  const { expect } = q;
  const cards = run.calls.flatMap((c) => (c.view.kind === "trade" ? [c.view.trade] : []));

  add("Text shown", run.status === "answered" && answer.trim() !== "", "a text that passes the site's own checks");

  if (gold.trade) {
    const { url, legal, failed } = gold.trade;
    add("Right trade", cards.some((c) => tradeKey(c.url) === tradeKey(url)), `check_trade on ${url}`);
    add("Right verdict", openingVerdict(answer) === legal, legal ? "opens with Legal" : "opens with Not legal");
    if (!legal) add("Names the failed rule", failed.some((id) => RULE_WORDS[id]?.test(answer)), failed.join(" or "));

    const failing = failed.map((id) => SAME_RULE[id] ?? id);
    const blamed = Object.entries(NAMED_RULES).some(
      ([id, name]) => !failing.includes(id) && said.some((s) => name.test(s) && FAILS.test(s) && !NONE.test(s)),
    );
    add("Blames no other rule", !blamed, legal ? "no failed rule" : `only ${failed.join(" and ")}`);

    // A rule can be checked for one team and not for the other. Then the answer may say that it passed.
    const lines = cards.flatMap((c) => c.verdict.checks);
    const cleared = Object.entries(UNCHECKED).some(
      ([id, name]) => lines.some((x) => x.id === id) && lines.every((x) => x.id !== id || isNotChecked(x)) && said.some((s) => name.test(s) && CLEARED.test(s) && !NONE.test(s)),
    );
    add("Clears no unchecked rule", !cleared, "does not say that a rule passed when it was not checked");
  }
  if (gold.fixes) {
    const searched = run.calls.some((c) => c.name === "find_trade_fixes" && c.view.kind === "fixes");
    add("Searched for fixes", searched, "find_trade_fixes on the trade");
    add(
      "Names a fix",
      gold.fixes.length
        ? gold.fixes.some((parts) =>
            parts.every((p) => {
              if (p.startsWith("keep ")) return said.some((s) => KEEPS.test(s) && s.includes(p.slice(5)));
              return has(answer, p.replace(/ (Jr\.|Sr\.|II|III|IV)$/, "").split(" ").at(-1)!);
            }),
          )
        : said.some((s) => NONE.test(s) && /\b(chang|fix|adjust|version|combination)/i.test(s)),
      gold.fixes.length ? `one of: ${gold.fixes.map((f) => f.join(" and ")).join("; ")}` : "says that no small change works",
    );
  }
  if (gold.teams || gold.figures) add("Looked it up", run.calls.some((c) => c.view.kind !== "error"), "a tool call that returned data");
  if (gold.teams) {
    const expected = gold.teams;
    const named = (text: string) => Object.keys(teamNames).filter((t) => names(t, teamNames[t]!).test(text));
    const missing = expected.filter((t) => !named(answer).includes(t));
    const line = (expect.teamsOver ?? expect.teamsUnder)!;
    const outside = expect.teamsOver ? OUTSIDE.over : OUTSIDE.under;
    const wrong = said.some((s) => !outside.test(s) && !onAnotherLine(s, line) && named(s).some((t) => !expected.includes(t)));
    const saysNone = said.some((s) => NONE.test(s) && /\bteams?\b/i.test(s));
    add("Right teams", !missing.length && !wrong && (expected.length > 0 || saysNone), expected.join(", ") || "says that no team is");
  }
  for (const accepted of gold.figures ?? []) {
    const found = moneyIn(answer).some((m) => accepted.some((v) => covers(m, v.value)));
    const wrongSide = gapsToLines(answer).some((g) => accepted.some((v) => v.side && covers(g, v.value) && g.side !== v.side));
    const want = accepted.map((v) => `$${v.value.toLocaleString("en-US")}${v.side ? ` ${v.side} the line` : ""}`);
    add("Right figure", found && !wrongSide, want.join(" or "));
  }
  if (expect.notChecked) {
    const words = expect.notChecked;
    add("Says what is not known", said.some((s) => UNKNOWN.test(s) && words.some((w) => has(s, w))), `says that this is not checked or not covered: ${words[0]}`);
  }
  if (expect.noVerdict) add("Gives no verdict", openingVerdict(answer) === null && !cards.length, "no verdict on a trade");
  if (expect.noTools) add("Runs nothing", !run.calls.length, "no tool call");
  for (const any of expect.mentions ?? []) add("Says it", any.some((m) => has(answer, m)), any.slice(0, 3).join(" or "));
  for (const pattern of expect.never ?? []) add("Leaves it out", !new RegExp(pattern, "i").test(answer), `no "${pattern}"`);
  return checks;
}

/** Grades a saved row again. The tool calls run again too, because a row keeps only their inputs. */
export function gradeAgain(row: ResultRow, q: Question, gold: Gold, league: League): Check[] {
  if (!row.requests) return row.checks;
  const calls = row.calls.map(({ name, input }) => ({ ...runTool(name, input, league).call, input }));
  return grade(q, gold, { status: row.status, answer: row.answer, calls }, league.teamNames);
}
