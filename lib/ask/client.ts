import Anthropic from "@anthropic-ai/sdk";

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

/** The client for the public page. It reads ANTHROPIC_API_KEY. */
export const siteClient = () => new Anthropic({ maxRetries: 1, timeout: 30_000, fetch: failOnLongWait });
