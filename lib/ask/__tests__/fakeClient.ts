import type { Client } from "../run";

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
export interface Turn {
  text?: string;
  tools?: { name: string; input: unknown }[];
  stop?: string;
}

/** Plays fixed turns in place of Claude and records each request. */
export function fakeClient(turns: Turn[]): { client: Client; requests: { messages: { role: string; content: unknown }[]; [k: string]: unknown }[] } {
  const requests: { messages: { role: string; content: unknown }[] }[] = [];
  const stream = (body: { messages: { role: string; content: unknown }[] }) => {
    const turn = turns[requests.length];
    requests.push(structuredClone(body));
    if (!turn) throw new Error("The fake client has no turn left");
    const content: Block[] = [
      ...(turn.text ? [{ type: "text" as const, text: turn.text }] : []),
      ...(turn.tools ?? []).map((t, i) => ({ type: "tool_use" as const, id: `t${requests.length}-${i}`, ...t })),
    ];
    const message = {
      content,
      stop_reason: turn.stop ?? (turn.tools ? "tool_use" : "end_turn"),
      usage: { input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    };
    return {
      async *[Symbol.asyncIterator]() {
        // Small pieces, so figures arrive split across deltas as they do live.
        for (const piece of (turn.text ?? "").match(/[\s\S]{1,3}/g) ?? []) {
          yield { type: "content_block_delta", delta: { type: "text_delta", text: piece } };
        }
      },
      finalMessage: async () => message,
    };
  };
  return { client: { messages: { stream } } as unknown as Client, requests };
}
