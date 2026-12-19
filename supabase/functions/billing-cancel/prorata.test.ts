import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.100.0";
import { cancelNow } from "./prorata.ts";

const CLAIM = {
  eligible: true, trial: false, order_id: "o1", deal_number: 77001, paid_amount: 90, period_days: 90,
  unused_days: 59, refund_amount: 59, attempt_id: "a1", choice_id: "c1", plan_id: "quarterly",
};

function fake(claim: Record<string, unknown> | { error: string } = CLAIM) {
  const rpc: [string, Record<string, unknown>][] = [];
  const events: string[] = [];
  const query = {
    select: () => query, eq: () => query, maybeSingle: () => ({ data: { name: "רבעוני" } }),
    insert: (row: { event_type: string }) => { events.push(row.event_type); return {}; },
  };
  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpc.push([name, args]);
      if (name === "prorata_quote") return { data: { ...CLAIM, attempt_id: undefined } };
      if (name === "claim_prorata_cancellation") {
        return "error" in claim ? { error: { message: claim.error } } : { data: claim };
      }
      return {};
    },
    from: () => query,
  };
  return { admin: admin as unknown as SupabaseClient, rpc, events };
}

Deno.test("preview returns the quote without ending anything", async () => {
  const { admin, rpc } = fake();
  const response = await cancelNow(admin, "u1", { mode: "now" });
  assertEquals((await response.json()).refund_amount, 59);
  assertEquals(rpc.map(([name]) => name), ["prorata_quote"]);
});

Deno.test("confirm ends, refunds the partial sum and records success", async () => {
  const { admin, rpc, events } = fake();
  const calls: unknown[] = [];
  const response = await cancelNow(admin, "u1", { mode: "now", action: "confirm", expected_refund: 59 },
    async (params) => { calls.push(params); return { ok: true, code: 0 }; });
  const body = await response.json();
  assertEquals([body.status, body.refund_status, body.refund_amount], ["canceled", "succeeded", 59]);
  assertEquals(calls, [{ transactionId: 77001, partialSum: 59 }]);
  assertEquals(rpc[0], ["claim_prorata_cancellation", { _user_id: "u1", _expected_refund: 59 }]);
  assertEquals(rpc[1], ["finish_prorata_refund", { _choice_id: "c1", _attempt_id: "a1", _ok: true, _code: 0 }]);
  assertEquals(events, ["billing_subscription_canceled", "billing_refunded"]);
});

Deno.test("a thrown refund goes to review and the subscription stays ended", async () => {
  const { admin, rpc, events } = fake();
  const response = await cancelNow(admin, "u1", { mode: "now", action: "confirm", expected_refund: 59 },
    () => Promise.reject(new Error("timeout")));
  assertEquals((await response.json()).refund_status, "review");
  assertEquals(rpc[1][1]._ok, false);
  assertEquals(events, ["billing_subscription_canceled"]);
});

Deno.test("trial ends without calling Cardcom; stale quote is refused", async () => {
  const trial = fake({ ...CLAIM, trial: true, refund_amount: 0, attempt_id: null });
  let called = false;
  const response = await cancelNow(trial.admin, "u1", { mode: "now", action: "confirm", expected_refund: 0 },
    async () => { called = true; return { ok: true }; });
  assertEquals([(await response.json()).refund_status, called], ["none", false]);

  const stale = fake({ error: "quote_changed" });
  const refused = await cancelNow(stale.admin, "u1", { mode: "now", action: "confirm", expected_refund: 60 });
  assertEquals([refused.status, (await refused.json()).error], [409, "quote_changed"]);
  const bad = await cancelNow(stale.admin, "u1", { mode: "now", action: "confirm", expected_refund: "x" });
  assertEquals(bad.status, 400);
});
