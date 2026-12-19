/**
 * "End now" cancellation: the service ends today and the unused whole days
 * are refunded (consumer protection law, sections 13c/13d).
 *
 *   preview   the end date, the calculation and the refund
 *   confirm   end the subscription, then ask Cardcom for the partial refund
 *
 * The database ends the subscription and reserves the refund in one step,
 * before Cardcom is called. A refund that fails or times out goes to the staff
 * refund queue and is never retried automatically: it may have gone through.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.100.0";
import { json, type JsonObject } from "../_shared/auth.ts";
import { notifyBilling, planName } from "../_shared/billing.ts";
import { flagRefundReview } from "../_shared/refundReview.ts";
import { refundTransaction } from "../_shared/cardcom.ts";

export type Quote = {
  eligible: boolean; reason?: string; trial?: boolean; order_id?: string; deal_number?: number;
  paid_amount?: number; period_days?: number; unused_days?: number; refund_amount?: number;
  ends_at?: string; period_end?: string;
};
type Claim = Quote & { attempt_id: string | null; choice_id: string; plan_id: string };
type Refund = typeof refundTransaction;

const CLAIM_ERRORS = ["quote_changed", "no_active_subscription", "refund_requires_review"];

export async function cancelNow(admin: SupabaseClient, userId: string, body: JsonObject, refund: Refund = refundTransaction) {
  if (body.action !== "confirm") {
    const { data, error } = await admin.rpc("prorata_quote", { _user_id: userId });
    if (error) throw error;
    const quote = data as Quote;
    if (!quote.eligible) return json({ error: quote.reason ?? "not_eligible" }, 409);
    return json(quote);
  }

  const expected = Number(body.expected_refund);
  if (!Number.isFinite(expected) || expected < 0) return json({ error: "invalid_request" }, 400);
  const { data, error } = await admin.rpc("claim_prorata_cancellation", { _user_id: userId, _expected_refund: expected });
  if (error) {
    const code = CLAIM_ERRORS.find((known) => error.message?.includes(known));
    console.warn("refund_claim_blocked", { route: "prorata", code });
    if (code) return json({ error: code }, 409);
    throw error;
  }
  const claim = data as Claim;
  const amount = Number(claim.refund_amount ?? 0);

  let refundStatus: "none" | "succeeded" | "review" = "none";
  if (amount > 0 && claim.attempt_id) {
    let ok = false;
    let code: number | null = null;
    try {
      const result = await refund({ transactionId: Number(claim.deal_number), partialSum: amount });
      ok = result.ok;
      code = result.code ?? null;
    } catch {
      console.error("billing_prorata_refund_unknown", { userId });
    }
    if (!ok) console.error("billing_prorata_refund_failed", { userId, code });
    try {
      const finished = await admin.rpc("finish_prorata_refund", {
        _choice_id: claim.choice_id, _attempt_id: claim.attempt_id, _ok: ok, _code: code,
      });
      if (finished.error) throw finished.error;
    } catch {
      console.error("billing_prorata_record_failed", { userId });
      await flagRefundReview(admin, claim.attempt_id);
      ok = false;
    }
    refundStatus = ok ? "succeeded" : "review";
  }

  const endedAt = new Date().toISOString();
  await notifyBilling(admin, userId, "billing_subscription_canceled", {
    plan_name: await planName(admin, claim.plan_id),
    ends_at: endedAt,
  });
  if (refundStatus === "succeeded") await notifyBilling(admin, userId, "billing_refunded", { amount });

  return json({ status: "canceled", ends_at: endedAt, refund_amount: amount, refund_status: refundStatus });
}
