/**
 * Admin-only refund of a paid order.
 *
 * Refunding ends the subscription the order bought: the money is gone, so the
 * access it paid for goes with it. Both refund paths reserve the order before calling Cardcom.
 */
import { authenticatedClients, hasRole, json, readJsonObject, servePost, isUuid } from "../_shared/auth.ts";
import { guardedRefund } from "../_shared/refundReview.ts";
import { refundTransaction } from "../_shared/cardcom.ts";
import { notifyBilling } from "../_shared/billing.ts";

servePost(async (req) => {
  const { user, admin } = await authenticatedClients(req);
  if (!(await hasRole(admin, user.id, "admin"))) return json({ error: "forbidden" }, 403);

  const body = await readJsonObject(req);
  const orderId = String(body.order_id ?? "");
  if (!isUuid(orderId)) return json({ error: "invalid_order" }, 400);

  const { data: order } = await admin
    .from("payment_orders")
    .select("id, user_id, plan_id, amount, status, deal_number, error, applied_at, for_period_end, kind")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return json({ error: "not_found" }, 404);
  if (order.status !== "paid" || !order.deal_number) return json({ error: "not_refundable" }, 409);

  const { data: claim, error: claimError } = await admin.rpc("claim_order_refund", {
    _order_id: order.id, _user_id: order.user_id, _amount: order.amount, _staff: true,
  });
  if (claimError || !claim) {
    console.warn("refund_claim_blocked", { orderId, route: "staff" });
    return json({ error: "refund_requires_review" }, 409);
  }
  return guardedRefund(admin, claim, async () => {
    const refund = await refundTransaction({ transactionId: Number(order.deal_number) });
    if (!refund.ok) {
      const failed = await admin.from("billing_refund_attempts")
        .update({ status: "failed", response_code: refund.code ?? null, completed_at: new Date().toISOString() }).eq("id", claim);
      if (failed.error) throw failed.error;
      console.error("billing_refund_rejected", { orderId, code: refund.code });
      return json({ error: "refund_rejected", description: refund.description ?? null }, 502);
    }

    const { data: flipped } = await admin
      .from("payment_orders")
      .update({ status: "refunded", refunded_at: new Date().toISOString(), refunded_amount: order.amount })
      .eq("id", order.id)
      .eq("status", "paid")
      .select("id");

    if (!flipped?.length) return json({ error: "refund_requires_review" }, 502);
    if (order.user_id) {
      // A duplicate charge granted nothing, so refunding it must not end the
      // subscription that the original payment paid for.
      const period = order.kind === "renewal" ? order.for_period_end : order.applied_at;
      if (order.error !== "period_already_paid" && period) {
        const ended = await admin
          .from("subscriptions")
          .update({
            status: "canceled",
            cancel_at_period_end: true,
            canceled_at: new Date().toISOString(),
            next_attempt_at: null,
          })
          .eq("user_id", order.user_id)
          .eq("current_period_start", period)
          .in("status", ["active", "past_due"]);
        if (ended.error) throw ended.error;
      }

      await notifyBilling(admin, order.user_id, "billing_refunded", { amount: order.amount });
    }

    const done = await admin.from("billing_refund_attempts")
      .update({ status: "succeeded", completed_at: new Date().toISOString() }).eq("id", claim);
    if (done.error) throw done.error;
    return json({ status: "refunded" });
  });
});
