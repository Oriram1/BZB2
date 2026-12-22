import { serviceClient } from "./auth.ts";
import { modelEnabled, mediaEnabled, assistantEnabled } from "./aiPolicy.ts";
import * as gemini from "./gemini.ts";

// Only the adapter knows the wire format. No automatic failover to another processor.
const adapter = gemini;
export const ProviderError = adapter.GeminiError;
export class AiUnavailable extends Error {}

type Channel = "model" | "media";
export function guardedTransport(
  approved: boolean,
  reserve: () => Promise<boolean>,
  send: typeof fetch,
): typeof fetch {
  return async (input, init) => {
    if (!approved || !(await reserve())) throw new AiUnavailable("ai_unavailable");
    return send(input, { ...init, redirect: "error" });
  };
}

function transport(channel: Channel, approved: boolean) {
  return guardedTransport(approved, async () => {
    // Reserve a configured upper estimate for every HTTP attempt, including retries.
    const calls = Number(Deno.env.get("AI_DAILY_CALLS"));
    const budget = Number(Deno.env.get("AI_DAILY_MICRO_USD"));
    const cost = Number(Deno.env.get("AI_" + channel.toUpperCase() + "_MAX_MICRO_USD"));
    if (![calls, budget, cost].every(n => Number.isSafeInteger(n) && n > 0)) return false;
    const { data, error } = await serviceClient().rpc("reserve_ai_call", {
      _calls: calls, _budget: budget, _cost: cost,
    });
    return !error && data === true;
  }, fetch);
}
export const mediaTransport = transport("media", mediaEnabled);
export const modelTransport = transport("model", modelEnabled);
/** Same provider and daily budget as "model", behind its own switch. */
export const assistantTransport = transport("model", assistantEnabled);

export function generateJson(options: Omit<Parameters<typeof adapter.generateJson>[0], "fetcher"> & { fetcher?: typeof fetch }) {
  return adapter.generateJson({
    ...options, fetcher: options.fetcher ?? modelTransport,
    contents: options.contents.map(({ role, text }) => ({
      role, text: text.replace(/[\w.+-]+@[\w.-]+|https?:\/\/\S+|www\.\S+|\+?\d[\d -]{7,}\d/gi, "[פרט מוסתר]"),
    })),
  });
}
export function transcribeAudio(options: Omit<Parameters<typeof adapter.transcribeAudio>[0], "fetcher"> & { fetcher?: typeof fetch }) {
  return adapter.transcribeAudio({ ...options, fetcher: options.fetcher ?? modelTransport });
}

export function manualReview() {
  return { verdict: "flagged" as const, reason: "הבדיקה האוטומטית לא הושלמה. נדרשת בדיקת צוות" };
}
