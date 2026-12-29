/** Runs the saved answers through today's answer checks and grader, with no request to Claude. */
import { readFileSync } from "node:fs";
import { Sources, Sentences, problemWith } from "@/lib/ask/check";
import { loadLeague } from "@/lib/ask/league";
import { runTool } from "@/lib/ask/tools";
import { goldFor } from "./gold";
import { grade } from "./grade";
import type { Question, ResultFile } from "./types";

const league = loadLeague();
const questions = JSON.parse(readFileSync("evals/questions.json", "utf8")) as Question[];
for (const path of process.argv.slice(2)) {
  const file = JSON.parse(readFileSync(path, "utf8")) as ResultFile;
  let right = 0;
  for (const row of file.rows) {
    const q = questions.find((x) => x.id === row.id)!;
    const sources = new Sources(q.question);
    const calls = row.calls.map(({ name, input }) => {
      const { call, content } = runTool(name, input, league);
      sources.add(content, call.view.kind === "trade" ? call.view.trade.verdict.legal : undefined);
      return { ...call, input };
    });
    const split = new Sentences();
    const parts = [...split.push(row.answer), split.rest()].filter(Boolean);
    const problem = parts.map((s, i) => problemWith(s, i === 0, sources)).find(Boolean);
    const failed = grade(q, goldFor(q, league), { status: row.status, answer: row.answer, calls }, league.teamNames).filter((c) => !c.ok);
    if (!failed.length) right += 1;
    if (problem || failed.length !== row.checks.filter((c) => !c.ok).length) {
      console.log(`${row.id} ${problem ?? ""} ${failed.map((c) => `${c.name}: ${c.want}`).join("; ") || "now passes"}`);
    }
  }
  console.log(`${path}: ${right} of ${file.rows.length}`);
}
