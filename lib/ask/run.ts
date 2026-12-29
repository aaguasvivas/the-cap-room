import type Anthropic from "@anthropic-ai/sdk";
import { Sentences, Sources, problemWith } from "./check";
import { costUsd, type Effort, type ModelId, type Tokens } from "./models";
import { SYSTEM_PROMPT } from "./prompt";
import { TOOL_DEFINITIONS, runTool } from "./tools";
import type { AskEvent, League, ToolCall } from "./types";

export const LIMITS = {
  questionChars: 300,
  /** Requests to Claude for one question, a rewrite included. */
  requests: 7,
  /** Per request. Thinking counts too. */
  outputTokens: 3000,
  totalMs: 50_000,
} as const;


/** The part of the SDK client this file uses, so a test can pass a fake one. */
export type Client = { messages: Pick<Anthropic["messages"], "stream"> };

export interface AskOptions {
  question: string;
  league: League;
  client: Client;
  model: ModelId;
  effort: Effort;
  signal?: AbortSignal;
  onEvent?: (e: AskEvent) => void;
}

export interface AskRun {
  /** "withheld": the text failed its checks twice, so the page shows the engine's result without it. */
  status: "answered" | "withheld";
  answer: string;
  /** Texts that failed a check, and why. */
  rejected: { text: string; problem: string }[];
  calls: (ToolCall & { input: unknown })[];
  requests: number;
  tokens: Tokens;
  costUsd: number;
  ms: number;
  /** Time until the first checked sentence of the final answer. */
  firstTextMs: number | null;
}

/** Claude stopped for a reason that leaves no usable answer, such as a refusal or a length limit. */
export class NoAnswer extends Error {
  constructor(readonly stopReason: string) {
    super(`Claude stopped without an answer: ${stopReason}`);
  }
}

/**
 * Answers one question. The site and the evals both call this function.
 * API errors and time-outs are thrown, for the caller to report.
 */
export async function ask({ question, league, client, model, effort, signal, onEvent = () => {} }: AskOptions): Promise<AskRun> {
  const start = Date.now();
  const deadline = AbortSignal.timeout(LIMITS.totalMs);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;

  const sources = new Sources(question);
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];
  const calls: AskRun["calls"] = [];
  const rejected: AskRun["rejected"] = [];
  const tokens: Tokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  let requests = 0;

  const finish = (status: AskRun["status"], answer: string, firstTextMs: number | null): AskRun => {
    const ms = Date.now() - start;
    onEvent({ type: "done", status, model, dataDate: league.dataDate, ms });
    return { status, answer, rejected, calls, requests, tokens, costUsd: costUsd(model, tokens), ms, firstTextMs };
  };

  while (requests < LIMITS.requests) {
    requests += 1;
    const sentences = new Sentences();
    let text = "";
    let shown = false;
    let problem: string | null = null;
    let firstTextMs: number | null = null;

    const show = (sentence: string) => {
      if (problem || !(text + sentence).trim()) return;
      problem = problemWith(sentence, !text.trim(), sources);
      text += sentence;
      if (problem) return;
      firstTextMs ??= Date.now() - start;
      shown = true;
      onEvent({ type: "text", text: sentence });
    };

    const stream = client.messages.stream(
      {
        model,
        max_tokens: LIMITS.outputTokens,
        output_config: { effort },
        cache_control: { type: "ephemeral" },
        system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        tools: TOOL_DEFINITIONS,
        // The last request must answer with what the tools already returned.
        ...(requests === LIMITS.requests ? { tool_choice: { type: "none" as const } } : {}),
        messages,
      },
      { signal: stop },
    );
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        for (const s of sentences.push(event.delta.text)) show(s);
      }
    }
    const message = await stream.finalMessage();
    tokens.input += message.usage.input_tokens;
    tokens.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
    tokens.cacheRead += message.usage.cache_read_input_tokens ?? 0;
    tokens.output += message.usage.output_tokens;

    if (message.stop_reason === "tool_use") {
      if (shown) onEvent({ type: "reset" });
      messages.push({ role: "assistant", content: message.content });
      const results = message.content.flatMap((block): Anthropic.ToolResultBlockParam[] => {
        if (block.type !== "tool_use") return [];
        const { call, content, isError } = runTool(block.name, block.input, league);
        sources.add(content, call.view.kind === "trade" ? call.view.trade.verdict.legal : undefined);
        calls.push({ ...call, input: block.input });
        onEvent({ type: "tool", call });
        return [{ type: "tool_result", tool_use_id: block.id, content, ...(isError ? { is_error: true } : {}) }];
      });
      messages.push({ role: "user", content: results });
      continue;
    }
    if (message.stop_reason !== "end_turn") throw new NoAnswer(message.stop_reason ?? "unknown");

    show(sentences.rest());
    if (!problem && !text.trim()) throw new NoAnswer("empty answer");
    if (!problem) return finish("answered", text.trim(), firstTextMs);

    const full = message.content.flatMap((b) => (b.type === "text" ? b.text : [])).join("");
    rejected.push({ text: full, problem });
    if (shown) onEvent({ type: "reset" });
    if (rejected.length > 1) break;
    messages.push(
      { role: "assistant", content: message.content },
      { role: "user", content: `An automatic check rejected that answer. ${problem} Write the whole answer again without that fault and without mentioning this check.` },
    );
  }
  return finish("withheld", "", null);
}
