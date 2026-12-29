import { MODELS } from "@/lib/ask/models";
import type { ResultFile } from "./types";

/** 95% Wilson interval for a share. It stays honest for a perfect score on few questions. */
export function wilson(right: number, total: number): [number, number] {
  const z = 1.96;
  const p = right / total;
  const mid = p + z ** 2 / (2 * total);
  const half = z * Math.sqrt((p * (1 - p)) / total + z ** 2 / (4 * total ** 2));
  const scale = 1 + z ** 2 / total;
  return [Math.max(0, (mid - half) / scale), Math.min(1, (mid + half) / scale)];
}

/** Every number on the scores page comes from here, computed from the raw rows. */
export function summarize(file: ResultFile) {
  const { rows } = file;
  const right = rows.filter((r) => r.passed).length;
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  const half = ms.length / 2;
  // A question that needs one request reads the whole fixed prompt from the cache, and nothing else.
  const promptTokens = Math.min(...rows.filter((r) => r.requests === 1).map((r) => r.tokens.cacheRead));
  const price = MODELS[file.model];
  return {
    model: file.model,
    name: price.name,
    right,
    total: rows.length,
    interval: wilson(right, rows.length),
    costPerQuestion: rows.reduce((sum, r) => sum + r.costUsd, 0) / rows.length,
    /** Added to the first question after the prompt cache has expired. */
    coldStart: (promptTokens * (price.cacheWrite - price.cacheRead)) / 1e6,
    medianMs: ((ms[Math.ceil(half) - 1] ?? 0) + (ms[Math.floor(half)] ?? 0)) / 2,
    slowMs: ms[Math.ceil(0.9 * ms.length) - 1] ?? 0,
    /** Answers whose first text failed a check on the site and was written again. */
    rewritten: rows.filter((r) => r.rejected.length > 0 && r.status === "answered").length,
    withheld: rows.filter((r) => r.status === "withheld").length,
  };
}
