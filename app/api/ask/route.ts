import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { siteClient } from "@/lib/ask/client";
import { loadLeague } from "@/lib/ask/league";
import { SITE_EFFORT, SITE_MODEL } from "@/lib/ask/models";
import { LIMITS, NoAnswer, ask } from "@/lib/ask/run";
import type { AskEvent, FailReason } from "@/lib/ask/types";

/** Longer than LIMITS.totalMs, so a slow answer ends with a message and not a cut connection. */
export const maxDuration = 60;

/** The question and nothing else: no history, model or ids from the browser. */
const Body = z.object({ question: z.string().trim().min(3).max(LIMITS.questionChars) }).strict();

function failReason(err: unknown): FailReason {
  if (err instanceof Anthropic.APIUserAbortError || err instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
  if (err instanceof Anthropic.APIError && (err.status === 429 || err.status === 402)) return "limit";
  if (err instanceof Anthropic.APIError && (err.status ?? 0) >= 500) return "busy";
  return "unavailable";
}

/**
 * POST /api/ask: body is { question }, response is newline-delimited JSON,
 * one AskEvent per line. Questions are not stored or logged.
 */
export async function POST(req: NextRequest) {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") {
    return NextResponse.json({ error: "Ask from the page itself." }, { status: 403 });
  }
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: `Send a question of 3 to ${LIMITS.questionChars} characters.` }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AskEvent) => {
        if (!req.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      };
      try {
        if (!process.env.ANTHROPIC_API_KEY) return send({ type: "failed", reason: "unavailable" });
        await ask({
          question: body.data.question,
          league: loadLeague(),
          client: siteClient(),
          model: SITE_MODEL,
          effort: SITE_EFFORT,
          signal: req.signal,
          onEvent: send,
        });
      } catch (err) {
        // Type, status and stop reason only. The question must not reach the logs.
        const status = err instanceof Anthropic.APIError ? err.status : err instanceof NoAnswer ? err.stopReason : "";
        console.error("ask failed:", err instanceof Error ? err.constructor.name : typeof err, status);
        send({ type: "failed", reason: failReason(err) });
      } finally {
        if (!req.signal.aborted) controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
