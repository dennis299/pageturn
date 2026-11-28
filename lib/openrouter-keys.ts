import { HttpError } from "@/lib/http";

/**
 * Every OpenRouter key the app has: OPENROUTER_API_KEY, then OPENROUTER_API_KEY_2 … _5.
 * Free models allow only so many requests per day for each account, so a second free
 * account's key lets a book carry on when the first one runs out for the day.
 */
export function openRouterKeys(): string[] {
  const names = ["OPENROUTER_API_KEY", "OPENROUTER_API_KEY_2", "OPENROUTER_API_KEY_3", "OPENROUTER_API_KEY_4", "OPENROUTER_API_KEY_5"];
  return [...new Set(names.map((n) => process.env[n]?.trim()).filter((k): k is string => Boolean(k)))];
}

/** Keys that hit a limit recently, and until when to leave them alone. */
const resting = new Map<string, number>();
const REST_MS = 60 * 60_000;

const LIMITED = /\b(429|402)\b|rate.?limit|too many requests|quota|credits?|insufficient|per.?day|limit (reached|exceeded)/i;

/** A failure that another account's key could get around (a daily cap, a rate limit, no credit). */
export function isKeyLimit(e: unknown): boolean {
  if (e instanceof HttpError && (e.status === 429 || e.status === 402)) return true;
  return LIMITED.test(e instanceof Error ? e.message : String(e));
}

/**
 * Runs a request with the first key that isn't resting, moving on to the next key when one hits
 * its limit. A key that hit a limit is skipped for an hour (on this server instance) so later
 * requests don't waste a call on it. Other errors are thrown straight away.
 */
export async function withOpenRouterKey<T>(run: (key: string) => Promise<T>): Promise<T> {
  const keys = openRouterKeys();
  if (!keys.length) throw new HttpError(500, "OPENROUTER_API_KEY is not set. Create a free key at openrouter.ai/keys.");
  const now = Date.now();
  // Fresh keys first, resting ones last (one may have recovered sooner than we think).
  const order = [...keys.filter((k) => (resting.get(k) ?? 0) <= now), ...keys.filter((k) => (resting.get(k) ?? 0) > now)];
  let last: unknown;
  for (const key of order) {
    try {
      const out = await run(key);
      resting.delete(key);
      return out;
    } catch (e) {
      if (!isKeyLimit(e)) throw e;
      resting.set(key, Date.now() + REST_MS);
      last = e;
    }
  }
  throw last;
}
