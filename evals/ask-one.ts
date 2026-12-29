/**
 * Asks questions from the command line and prints the answer, the tool calls and the cost.
 *   npm run ask -- claude-haiku-5-5 medium "Which teams are over the second apron?"
 */
import Anthropic from "@anthropic-ai/sdk";
import { loadLeague } from "@/lib/ask/league";
import { MODELS, type Effort, type ModelId } from "@/lib/ask/models";
import { ask } from "@/lib/ask/run";
import { logSpend } from "./spend";

async function main() {
  const [model, effort, ...questions] = process.argv.slice(2);
  if (!model || !(model in MODELS) || !effort || !questions.length) throw new Error("Usage: ask-one <model> <effort> <question> ...");
  for (const question of questions) {
    console.log(`\n### ${question}`);
    const run = await ask({
      question,
      league: loadLeague(),
      client: new Anthropic({ maxRetries: 1 }),
      model: model as ModelId,
      effort: effort as Effort,
    });
    console.log(
      `[${run.status}] ${run.ms} ms, first text ${run.firstTextMs} ms, $${run.costUsd.toFixed(5)}, ${run.requests} requests, ${JSON.stringify(run.tokens)}`,
    );
    logSpend(`one question, ${model} ${effort}`, run.costUsd);
    for (const c of run.calls) console.log(`  ${c.name} ${JSON.stringify(c.input)} -> ${c.label}`);
    for (const r of run.rejected) console.log(`  rejected: ${r.problem}\n    ${r.text}`);
    console.log(run.answer);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? `${err.constructor.name}: ${err.message}` : err);
  process.exit(1);
});
