/** Records an answer to each example question, for the times when Claude is not available. Needs ANTHROPIC_API_KEY. */
import { writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { EXAMPLES } from "@/lib/ask/examples";
import { loadLeague } from "@/lib/ask/league";
import { SITE_EFFORT, SITE_MODEL } from "@/lib/ask/models";
import { ask } from "@/lib/ask/run";
import type { AskEvent, Recording } from "@/lib/ask/types";
import { logSpend } from "./spend";

async function main() {
  const league = loadLeague();
  const client = new Anthropic({ maxRetries: 3 });
  const recordings = await Promise.all(
    EXAMPLES.map(async (question): Promise<Recording> => {
      const events: AskEvent[] = [];
      const run = await ask({ question, league, client, model: SITE_MODEL, effort: SITE_EFFORT, onEvent: (e) => events.push(e) });
      logSpend(`recorded answer, ${SITE_MODEL} ${SITE_EFFORT}`, run.costUsd);
      if (run.status !== "answered") throw new Error(`No text to record for: ${question}`);
      console.log(`${question}\n  ${run.answer.replace(/\n+/g, "\n  ")}\n`);
      return { question, recordedOn: new Date().toISOString().slice(0, 10), events };
    }),
  );
  writeFileSync("evals/recorded.json", `${JSON.stringify(recordings, null, 1)}\n`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
