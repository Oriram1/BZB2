import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { AiUnavailable, guardedTransport, mediaTransport, modelTransport, manualReview } from "./ai.ts";
Deno.test("unapproved channels never dispatch and failed checks require staff", async () => {
  for (const send of [modelTransport, mediaTransport]) {
    await assertRejects(() => send("https://example.invalid"), AiUnavailable);
  }
  assertEquals(manualReview().verdict, "flagged");
});
Deno.test("even a retry needs a new reservation", async () => {
  let calls = 0;
  let reservations = 0;
  const send = guardedTransport(true, () => Promise.resolve(++reservations === 1), () => {
    calls++;
    return Promise.resolve(new Response(null, { status: 400 }));
  });
  await send("https://example.invalid");
  await assertRejects(() => send("https://example.invalid"), AiUnavailable);
  assertEquals(calls, 1);
});
