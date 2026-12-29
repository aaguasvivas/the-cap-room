import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { failReason, siteClient } from "../client";
import { NoAnswer } from "../run";

const reply = (status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "limit" } }), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
/** The answer of the API at the spend limit that a workspace sets for itself. Text from the page "Rate limits" of the Claude docs. */
const SPEND_LIMIT = "You have reached your specified workspace API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.";
const badRequest = (message: string) =>
  new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message } }), {
    status: 400,
    headers: { "content-type": "application/json" },
  });
const send = () => siteClient().messages.create({ model: "claude-haiku-5-5", max_tokens: 1, messages: [{ role: "user", content: "x" }] });

describe("the client of the public page", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("fails at once when the API asks for a long wait", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "not-a-real-key");
    const fake = vi.fn(async () => reply(429, { "retry-after": "600" }));
    vi.stubGlobal("fetch", fake);
    const err = await send().catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 429 });
    expect(failReason(err)).toBe("limit");
    expect(fake).toHaveBeenCalledTimes(1);
  });

  it("tells the spend limit from another bad request", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "not-a-real-key");
    vi.stubGlobal("fetch", vi.fn(async () => badRequest(SPEND_LIMIT)));
    expect(failReason(await send().catch((e: unknown) => e))).toBe("limit");
    vi.stubGlobal("fetch", vi.fn(async () => badRequest("max_tokens: Field required")));
    expect(failReason(await send().catch((e: unknown) => e))).toBe("unavailable");
  });

  it("names an overload that comes in the middle of a stream, and an answer that Claude did not finish", () => {
    // The SDK builds the error of a stream this way, without a status.
    const overloaded = new Anthropic.APIError(undefined, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, undefined, undefined);
    expect(failReason(overloaded)).toBe("busy");
    expect(failReason(new NoAnswer("refusal"))).toBe("stopped");
    expect(failReason(new Error("?"))).toBe("unavailable");
  });

  it("tries once more after a short failure", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "not-a-real-key");
    const fake = vi.fn(async () => reply(529, {}));
    vi.stubGlobal("fetch", fake);
    await expect(send()).rejects.toMatchObject({ status: 529 });
    expect(fake).toHaveBeenCalledTimes(2);
  });
});
