/** Dollars per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing, read 2026-12-29. */
export const MODELS = {
  "claude-opus-5-6": { name: "Claude Opus 5.6", input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
  "claude-sonnet-5-6": { name: "Claude Sonnet 5.6", input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
  "claude-haiku-5-5": { name: "Claude Haiku 5.5", input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5 },
} as const;

export type ModelId = keyof typeof MODELS;

export type Effort = "low" | "medium" | "high";

/** What the public page uses: the cheapest of the models with the best held-out score, see /ask/scores. */
export const SITE_MODEL: ModelId = "claude-sonnet-5-6";
export const SITE_EFFORT: Effort = "medium";

export interface Tokens {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export function costUsd(model: ModelId, t: Tokens): number {
  const p = MODELS[model];
  return (t.input * p.input + t.cacheWrite * p.cacheWrite + t.cacheRead * p.cacheRead + t.output * p.output) / 1e6;
}
