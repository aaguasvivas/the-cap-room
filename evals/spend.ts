import { appendFileSync, existsSync, readFileSync } from "node:fs";

/** Local record of every dollar spent on runs from this checkout. Not committed. */
const FILE = "evals/spend.tsv";

export function logSpend(what: string, usd: number): void {
  appendFileSync(FILE, `${new Date().toISOString()}\t${usd.toFixed(6)}\t${what}\n`);
}

export function totalSpend(): number {
  if (!existsSync(FILE)) return 0;
  return readFileSync(FILE, "utf8").split("\n").reduce((sum, line) => sum + (Number(line.split("\t")[1]) || 0), 0);
}
