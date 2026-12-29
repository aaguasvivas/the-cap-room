import Anthropic from "@anthropic-ai/sdk";
import { NoAnswer } from "./run";
import type { FailReason } from "./types";

/**
 * After a 429 or an overload, the SDK waits as long as the response asks before
 * it tries again. That can be minutes when the spend limit is reached. A visitor
 * should see the recorded answers at once, so a long wait counts as a failure.
 */
const failOnLongWait: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  if (!(Number(res.headers.get("retry-after")) > 2)) return res;
  const headers = new Headers(res.headers);
  headers.set("x-should-retry", "false");
  return new Response(res.body, { status: res.status, headers });
};

/** What the page tells the visitor about a failure. */
export function failReason(err: unknown): FailReason {
  if (err instanceof NoAnswer) return "stopped";
  if (err instanceof Anthropic.APIUserAbortError || err instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
  if (!(err instanceof Anthropic.APIError)) return "unavailable";
  // A spend limit that the workspace sets for itself comes back as a plain 400. Only its message tells it apart.
  if (err.status === 400 && /reached your specified .*usage limits/i.test(err.message)) return "limit";
  if (err.status === 429 || err.status === 402 || err.type === "rate_limit_error") return "limit";
  // An error in the middle of a stream has a type and no status.
  if ((err.status ?? 0) >= 500 || err.type === "overloaded_error" || err.type === "api_error") return "busy";
  return "unavailable";
}

/** The client for the public page. It reads ANTHROPIC_API_KEY. */
export const siteClient = () => new Anthropic({ maxRetries: 1, timeout: 30_000, fetch: failOnLongWait });
