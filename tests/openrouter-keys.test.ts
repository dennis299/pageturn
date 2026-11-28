import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/lib/http";

describe("withOpenRouterKey", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("OPENROUTER_API_KEY", "key-one");
    vi.stubEnv("OPENROUTER_API_KEY_2", "key-two");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("moves to the second account's key when the first hits its daily cap", async () => {
    const { withOpenRouterKey } = await import("@/lib/openrouter-keys");
    const tried: string[] = [];
    const out = await withOpenRouterKey(async (k) => {
      tried.push(k);
      if (k === "key-one") throw new HttpError(429, "OpenRouter 429: Rate limit exceeded: free-models-per-day");
      return "audio";
    });
    expect(out).toBe("audio");
    expect(tried).toEqual(["key-one", "key-two"]);
  });

  it("skips a key that just hit its limit on the next request", async () => {
    const { withOpenRouterKey } = await import("@/lib/openrouter-keys");
    await withOpenRouterKey(async (k) => {
      if (k === "key-one") throw new HttpError(429, "OpenRouter 429: limit");
      return 1;
    });
    const tried: string[] = [];
    await withOpenRouterKey(async (k) => (tried.push(k), 1));
    expect(tried).toEqual(["key-two"]);
  });

  it("doesn't swap keys for errors a key can't fix", async () => {
    const { withOpenRouterKey } = await import("@/lib/openrouter-keys");
    const tried: string[] = [];
    await expect(
      withOpenRouterKey(async (k) => {
        tried.push(k);
        throw new HttpError(400, "bad voice");
      }),
    ).rejects.toThrow("bad voice");
    expect(tried).toEqual(["key-one"]);
  });
});
