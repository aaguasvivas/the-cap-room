/** Writes the expected values for every question, from the engine and the data. Run it after a data or engine change. */
import { readFileSync, writeFileSync } from "node:fs";
import { loadLeague } from "@/lib/ask/league";
import { goldFor } from "./gold";
import type { GoldFile, Question } from "./types";

const questions = JSON.parse(readFileSync("evals/questions.json", "utf8")) as Question[];
const league = loadLeague();
const file: GoldFile = { dataDate: league.dataDate, gold: Object.fromEntries(questions.map((q) => [q.id, goldFor(q, league)])) };
writeFileSync("evals/gold.json", `${JSON.stringify(file, null, 2)}\n`);
for (const q of questions) {
  const g = file.gold[q.id]!;
  const parts = [
    g.trade && `${g.trade.legal ? "legal" : `not legal (${g.trade.failed.join(", ")})`}`,
    g.fixes && `${g.fixes.length} fixes: ${g.fixes.map((f) => f.join("+")).join(" | ")}`,
    g.teams && `teams ${g.teams.join(" ") || "none"}`,
    g.figures && `figures ${g.figures.map((f) => f.map((v) => `${v.value}${v.side ? ` ${v.side}` : ""}`).join("/")).join(", ")}`,
  ].filter(Boolean);
  console.log(`${q.id} ${q.kind.padEnd(28)} ${parts.join("; ") || "no value to look up"}`);
}
