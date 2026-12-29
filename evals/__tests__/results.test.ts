import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadLeague } from "@/lib/ask/league";
import { SITE_MODEL, costUsd } from "@/lib/ask/models";
import { gradeAgain } from "../grade";
import { summarize, wilson } from "../summary";
import type { GoldFile, Question, ResultFile } from "../types";

const league = loadLeague();
const questions = JSON.parse(readFileSync("evals/questions.json", "utf8")) as Question[];
const { gold } = JSON.parse(readFileSync("evals/gold.json", "utf8")) as GoldFile;
const files = readdirSync("evals/results")
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(`evals/results/${f}`, "utf8")) as ResultFile);

describe("the committed results", () => {
  it("hold every held-out question once per model, and no tuning question", () => {
    const ids = questions.filter((q) => q.split === "held-out").map((q) => q.id).sort();
    expect(files).toHaveLength(3);
    for (const f of files) {
      expect(f.split).toBe("held-out");
      expect(f.rows.map((r) => r.id).sort()).toEqual(ids);
      expect(f.commit).not.toContain("+");
    }
  });

  it("carry the cost that their token counts give", () => {
    for (const f of files) for (const r of f.rows) expect(r.costUsd).toBeCloseTo(costUsd(f.model, r.tokens), 10);
  });

  // The questions belong to the data of one day. After a data update, freeze the answers and run the evals again.
  it.skipIf(files.some((f) => f.dataDate !== league.dataDate))("get the same grades when the saved answers are graded again", () => {
    for (const f of files) {
      for (const r of f.rows) {
        const checks = gradeAgain(r, questions.find((q) => q.id === r.id)!, gold[r.id]!, league);
        expect(r.checks, `${f.model} ${r.id}`).toEqual(checks);
        expect(r.passed).toBe(checks.every((c) => c.ok));
      }
    }
  });

  it("support the choice of the site's model: the cheapest of those with the best score", () => {
    const all = files.map(summarize);
    const best = Math.max(...all.map((s) => s.right));
    const cheapest = all.filter((s) => s.right === best).sort((a, b) => a.costPerQuestion - b.costPerQuestion)[0]!;
    expect(cheapest.model).toBe(SITE_MODEL);
  });
});

describe("the README", () => {
  it("states the scores, costs and times of the committed results", () => {
    const readme = readFileSync("README.md", "utf8");
    for (const s of files.map(summarize)) {
      const cost = s.costPerQuestion.toFixed(s.costPerQuestion < 0.001 ? 4 : 3);
      const row = readme.split("\n").find((l) => l.startsWith("|") && l.includes(s.name));
      expect(row, s.name).toContain(`| ${s.right} of ${s.total} | $${cost} | ${(s.medianMs / 1000).toFixed(1)} s |`);
    }
  });
});

describe("the interval", () => {
  it("matches published Wilson values", () => {
    const [low, high] = wilson(8, 10);
    expect(low).toBeCloseTo(0.4902, 3);
    expect(high).toBeCloseTo(0.9433, 3);
    expect(wilson(10, 10)[0]).toBeCloseTo(0.7225, 3);
    expect(wilson(10, 10)[1]).toBe(1);
  });
});
