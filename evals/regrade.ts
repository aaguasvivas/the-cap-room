/**
 * Grades the saved answers again, with no request to Claude and no API key.
 *   npm run evals:regrade            shows what would change
 *   npm run evals:regrade -- --write saves the new grades
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { loadLeague } from "@/lib/ask/league";
import { gradeAgain } from "./grade";
import type { GoldFile, Question, ResultFile } from "./types";

const league = loadLeague();
const questions = JSON.parse(readFileSync("evals/questions.json", "utf8")) as Question[];
const { gold } = JSON.parse(readFileSync("evals/gold.json", "utf8")) as GoldFile;

for (const name of readdirSync("evals/results").filter((f) => f.endsWith(".json"))) {
  const path = `evals/results/${name}`;
  const file = JSON.parse(readFileSync(path, "utf8")) as ResultFile;
  if (file.dataDate !== league.dataDate) {
    console.log(`${name}: skipped, it used the data of ${file.dataDate}`);
    continue;
  }
  const before = file.rows.filter((r) => r.passed).length;
  for (const row of file.rows) {
    const checks = gradeAgain(row, questions.find((q) => q.id === row.id)!, gold[row.id]!, league);
    const passed = checks.every((c) => c.ok);
    if (passed !== row.passed) console.log(`${name} ${row.id}: ${row.passed ? "right" : "wrong"} before, ${passed ? "right" : "wrong"} now`);
    Object.assign(row, { passed, checks });
  }
  console.log(`${name}: ${file.rows.filter((r) => r.passed).length} of ${file.rows.length} right, ${before} before`);
  if (process.argv.includes("--write")) writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`);
}
