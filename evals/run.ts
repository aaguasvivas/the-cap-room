/**
 * Runs the question set through the same function the site uses, and saves every answer.
 *   npm run evals -- --model claude-haiku-5-5 --split dev
 * The held-out part is for the final score. A second held-out run needs --again.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { loadLeague } from "@/lib/ask/league";
import { MODELS, type Effort, type ModelId } from "@/lib/ask/models";
import { NoAnswer, ask } from "@/lib/ask/run";
import { goldFor } from "./gold";
import { grade } from "./grade";
import { logSpend, totalSpend } from "./spend";
import type { GoldFile, Question, ResultFile, ResultRow } from "./types";

const { values: args } = parseArgs({
  options: {
    model: { type: "string", default: "claude-haiku-5-5" },
    effort: { type: "string", default: "medium" },
    split: { type: "string", default: "dev" },
    only: { type: "string" },
    parallel: { type: "string", default: "4" },
    budget: { type: "string", default: "1" },
    again: { type: "boolean", default: false },
  },
});

async function main() {
  const model = args.model as ModelId;
  const effort = args.effort as Effort;
  const split = args.split as Question["split"];
  if (!(model in MODELS)) throw new Error(`Unknown model ${model}`);
  const out = `evals/results/${split === "dev" ? "dev/" : ""}${model}-${effort}.json`;
  if (split === "held-out" && existsSync(out) && !args.again) {
    throw new Error(`${out} exists. The held-out part runs once per version of the assistant. Pass --again to replace it.`);
  }

  const league = loadLeague();
  const all = JSON.parse(readFileSync("evals/questions.json", "utf8")) as Question[];
  const gold = JSON.parse(readFileSync("evals/gold.json", "utf8")) as GoldFile;
  const stale = all.filter((q) => JSON.stringify(goldFor(q, league)) !== JSON.stringify(gold.gold[q.id])).map((q) => q.id);
  if (stale.length) throw new Error(`The data or the engine changed since the answers were frozen: ${stale.join(", ")}. Run npm run evals:freeze.`);

  const only = args.only?.split(",");
  const questions = all.filter((q) => q.split === split && (!only || only.includes(q.id)));
  const client = new Anthropic({ maxRetries: 3 });
  // The results of another model's run do not change this one.
  const paths = ["lib", "engine", "data", "evals", ":!evals/results", ":!evals/spend.tsv"];
  const dirty = execFileSync("git", ["status", "--porcelain", "--", ...paths], { encoding: "utf8" }).trim();
  const file: ResultFile = {
    model,
    effort,
    split,
    startedAt: new Date().toISOString(),
    commit: execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim() + (dirty ? "+" : ""),
    dataDate: league.dataDate,
    parallel: Number(args.parallel),
    rows: [],
    errors: [],
  };

  let spent = 0;
  async function one(q: Question) {
    if (spent > Number(args.budget)) {
      file.errors.push({ id: q.id, error: `not run, the budget of $${args.budget} is used up` });
      return;
    }
    try {
      const run = await ask({ question: q.question, league, client, model, effort });
      spent += run.costUsd;
      const checks = grade(q, gold.gold[q.id]!, run, league.teamNames);
      const row: ResultRow = {
        id: q.id,
        passed: checks.every((c) => c.ok),
        checks,
        status: run.status,
        answer: run.answer,
        calls: run.calls.map(({ name, label, input }) => ({ name, label, input })),
        rejected: run.rejected,
        requests: run.requests,
        tokens: run.tokens,
        costUsd: run.costUsd,
        ms: run.ms,
      };
      file.rows.push(row);
      const bad = checks.filter((c) => !c.ok);
      console.log(`${row.passed ? "pass" : "FAIL"} ${q.id} ${(run.ms / 1000).toFixed(1)}s $${run.costUsd.toFixed(4)} ${q.question}`);
      if (bad.length) {
        for (const c of bad) console.log(`       ${c.name}: wanted ${c.want}`);
        console.log(`       > ${run.answer.replace(/\n+/g, " / ") || "(hidden)"}`);
        for (const r of run.rejected) console.log(`       rejected: ${r.problem}`);
      }
    } catch (err) {
      // A refusal or a cut-off answer is Claude's result. A network or rate fault is not.
      if (err instanceof NoAnswer) {
        file.rows.push({
          id: q.id, passed: false, checks: [{ name: "Text shown", ok: false, want: `an answer, but Claude stopped: ${err.stopReason}` }],
          status: "withheld", answer: "", calls: [], rejected: [], requests: 0,
          tokens: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }, costUsd: 0, ms: 0,
        });
      } else {
        file.errors.push({ id: q.id, error: err instanceof Error ? `${err.constructor.name}: ${err.message.slice(0, 200)}` : String(err) });
      }
      console.log(`${err instanceof NoAnswer ? "FAIL" : "ERROR"} ${q.id} ${err instanceof Error ? err.message.slice(0, 200) : err}`);
    }
  }

  // The first question fills the prompt cache for the rest.
  const [first, ...rest] = questions;
  if (first) await one(first);
  const queue = [...rest];
  await Promise.all(Array.from({ length: file.parallel }, async () => {
    for (let q = queue.shift(); q; q = queue.shift()) await one(q);
  }));

  file.rows.sort((a, b) => a.id.localeCompare(b.id));
  logSpend(`${split} ${model} ${effort}, ${file.rows.length} questions`, spent);
  if (!only) {
    mkdirSync(out.replace(/\/[^/]+$/, ""), { recursive: true });
    writeFileSync(out, `${JSON.stringify(file, null, 1)}\n`);
  }
  const ms = file.rows.map((r) => r.ms).sort((a, b) => a - b);
  console.log(
    `\n${model} ${effort} ${split}: ${file.rows.filter((r) => r.passed).length} of ${file.rows.length} right, ${file.errors.length} errors, ` +
      `median ${((ms[Math.floor(ms.length / 2)] ?? 0) / 1000).toFixed(1)}s, $${(spent / Math.max(1, file.rows.length)).toFixed(4)} a question, ` +
      `$${spent.toFixed(3)} this run, $${totalSpend().toFixed(3)} in all`,
  );
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
