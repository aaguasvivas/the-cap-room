import { afterEach, describe, expect, it, vi } from "vitest";
import { siteClient } from "../client";

const reply = (status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "limit" } }), {
    status,
    headers: { "content-type": "application/json", ...headers },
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
    await expect(send()).rejects.toMatchObject({ status: 429 });
    expect(fake).toHaveBeenCalledTimes(1);
  });

  it("tries once more after a short failure", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "not-a-real-key");
    const fake = vi.fn(async () => reply(529, {}));
    vi.stubGlobal("fetch", fake);
    await expect(send()).rejects.toMatchObject({ status: 529 });
    expect(fake).toHaveBeenCalledTimes(2);
  });
});
