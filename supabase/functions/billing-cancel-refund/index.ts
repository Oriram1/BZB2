/**
 * Cancellation with a refund, for a specific eligible order.
 *
 *   preview   what the user would get back and which tasks they must decide on
 *   confirm   do it
 *
 * The refund never depends on another charge. Open tasks nobody took are
 * removed, unless the user separately agrees (`keep_paid`) to keep chosen ones
 * for the task fee each. That optional charge runs only AFTER the refund; if it
 * fails, the refund stands and those tasks are removed. A task a worker already
 * took, and the first task ever published, stay without any charge.
 *
 * An optional `reason` (regret / service_problem / other) is recorded for staff.
 * It never blocks the request and never allows a deduction.
 */
import { authenticatedClients, json, readJsonObject, servePost, isUuid } from "../_shared/auth.ts";
import { guardedRefund } from "../_shared/refundReview.ts";
import { refundTransaction } from "../_shared/cardcom.ts";
import { notifyBilling } from "../_shared/billing.ts";
import { billingGate } from "../_shared/billingGuards.ts";
import { DEFAULT_TASK_FEE, round2 } from "../_shared/billingPolicy.ts";
import { chargeSavedCard, markChargePaid } from "../_shared/taskBilling.ts";

const REASONS = ["regret", "service_problem", "other"];

type PlanRow = { task_id: string; name: string; locked: boolean; is_first: boolean };
type UpgradeCharge = { id: string; amount: number | string; deal_number: number | null };

servePost(async (req) => {
  const { user, admin } = await authenticatedClients(req);
  const gated = await billingGate(admin, user.id, "tasker");
  if (gated) return gated;

  const body = await readJsonObject(req);
  const action = String(body.action ?? "preview");
  if (!["preview", "confirm"].includes(action)) return json({ error: "invalid_action" }, 400);

  const { data: eligibility, error: eligibilityError } = await admin.rpc("cancel_refund_eligibility", { _user_id: user.id });
  if (eligibilityError) throw eligibilityError;
  const elig = eligibility as { eligible: boolean; reason?: string; order_id?: string; deal_number?: number; amount?: number; paid_at?: string };
  if (!elig?.eligible) return json({ error: elig?.reason ?? "not_eligible" }, 409);

  const { data: upgradeData, error: upgradeError } = await admin
    .from("billing_charges")
    .select("id, amount, deal_number")
    .eq("user_id", user.id)
    .eq("purpose", "plan_change")
    .eq("status", "paid")
    .gte("paid_at", elig.paid_at!)
    .order("paid_at", { ascending: true });
  if (upgradeError) throw upgradeError;
  const upgrades = (upgradeData ?? []) as UpgradeCharge[];
  if (!elig.order_id || !elig.deal_number || !Number.isFinite(Number(elig.amount)) ||
      upgrades.some((charge) => !charge.deal_number || !Number.isFinite(Number(charge.amount)))) {
    return json({ error: "refund_requires_review" }, 409);
  }
  const refundAmount = round2(Number(elig.amount) + upgrades.reduce((sum, charge) => sum + Number(charge.amount), 0));

  const { data: priorAttempt, error: priorError } = await admin
    .from("billing_refund_attempts")
    .select("id")
    .eq("target_kind", "cancellation")
    .eq("target_id", elig.order_id)
    .maybeSingle();
  if (priorError) throw priorError;
  if (priorAttempt) return json({ error: "refund_requires_review" }, 409);

  const { data: planRows, error: planError } = await admin.rpc("cancel_task_plan", { _user_id: user.id });
  if (planError) throw planError;
  const tasks = (planRows ?? []) as PlanRow[];
  const { data: feeData, error: feeError } = await admin.rpc("billing_setting_number", { _key: "task_fee", _fallback: DEFAULT_TASK_FEE });
  if (feeError) throw feeError;
  const fee = Number(feeData ?? DEFAULT_TASK_FEE);

  // Only open, untaken tasks other than the first one can be kept for a fee.
  const droppable = new Set(tasks.filter((task) => !task.locked && !task.is_first).map((task) => task.task_id));

  if (action === "preview") {
    return json({
      eligible: true,
      order_id: elig.order_id,
      refund_amount: refundAmount,
      task_fee: fee,
      tasks: tasks.map((task) => ({ id: task.task_id, name: task.name, locked: task.locked, is_first: task.is_first })),
      difference_if_keep_all: round2(fee * droppable.size),
    });
  }

  const requested = Array.isArray(body.delete_task_ids) ? body.delete_task_ids.map(String) : [];
  if (requested.some((id) => !isUuid(id))) return json({ error: "invalid_task" }, 400);
  const reason = body.reason == null || body.reason === "" ? null : String(body.reason);
  if (reason !== null && !REASONS.includes(reason)) return json({ error: "invalid_reason" }, 400);
  const note = String(body.reason_note ?? "").trim().slice(0, 500);
  const keepPaid = body.keep_paid === true;
  // Without the separate consent every droppable task goes. Locked tasks and
  // the first task are never removed, whatever was sent.
  const keptForFee = keepPaid ? [...droppable].filter((id) => !requested.includes(id)) : [];
  const toDelete = [...droppable].filter((id) => !keptForFee.includes(id));
  const kept = tasks.filter((task) => !toDelete.includes(task.task_id));
  const difference = round2(fee * keptForFee.length);

  // Claim the whole cancellation before any external call. A second request
  // cannot race the first into a second refund.
  if (body.order_id !== elig.order_id || body.expected_refund !== refundAmount || body.expected_difference !== difference) {
    return json({ error: "refund_preview_changed" }, 409);
  }
  const { data: batch, error: batchError } = await admin.rpc("claim_order_refund", {
    _user_id: user.id, _order_id: elig.order_id, _amount: refundAmount, _staff: false,
  });
  if (batchError || !batch) {
    console.warn("refund_claim_blocked", { orderId: elig.order_id, route: "full" });
    return json({ error: "refund_requires_review" }, 409);
  }

  let removed = toDelete.length;
  const result = await guardedRefund(admin, batch, async () => {
    const transactions = [
      ...upgrades.map((charge) => ({ kind: "plan_change", id: charge.id, deal: Number(charge.deal_number), amount: Number(charge.amount) })),
      { kind: "payment_order", id: elig.order_id, deal: Number(elig.deal_number), amount: Number(elig.amount) },
    ];
    for (const transaction of transactions) {
      const { data: attempt, error: attemptError } = await admin
        .from("billing_refund_attempts")
        .insert({ user_id: user.id, target_kind: transaction.kind, target_id: transaction.id,
          transaction_id: transaction.deal, amount: transaction.amount })
        .select("id")
        .single();
      if (attemptError || !attempt) return json({ error: "refund_requires_review" }, 409);

      // A timeout may mean Cardcom received the refund. Never retry blindly.
      const refund = await refundTransaction({ transactionId: transaction.deal });
      if (!refund.ok) {
        console.error("billing_cancel_refund_rejected", { userId: user.id, transactionId: transaction.deal,
          code: refund.code, description: refund.description });
        const failed = await admin.from("billing_refund_attempts")
          .update({ status: "failed", response_code: refund.code ?? null, completed_at: new Date().toISOString() })
          .eq("id", attempt.id);
        if (failed.error) throw failed.error;
        return json({ error: "refund_requires_review" }, 502);
      }

      const table = transaction.kind === "payment_order" ? "payment_orders" : "billing_charges";
      const { data: flipped, error: flipError } = await admin.from(table)
        .update({ status: "refunded", refunded_at: new Date().toISOString(), ...(transaction.kind === "payment_order" ? { refunded_amount: transaction.amount } : {}) })
        .eq("id", transaction.id)
        .eq("status", "paid")
        .select("id");
      if (flipError || !flipped?.length) {
        console.error("billing_cancel_refund_record_failed", { userId: user.id, target: transaction.id, error: flipError });
        return json({ error: "refund_requires_review" }, 502);
      }
      const completed = await admin.from("billing_refund_attempts")
        .update({ status: "succeeded", completed_at: new Date().toISOString() })
        .eq("id", attempt.id);
      if (completed.error) throw completed.error;
    }

    const { data: applied, error: applyError } = await admin.rpc("apply_refund_cancellation", { _user_id: user.id, _delete_task_ids: toDelete, _order_id: elig.order_id });
    if (applyError) throw applyError;
    const batchCompleted = await admin.from("billing_refund_attempts")
      .update({ status: "succeeded", completed_at: new Date().toISOString() })
      .eq("id", batch);
    if (batchCompleted.error) throw batchCompleted.error;
    removed = (applied as { removed?: number } | null)?.removed ?? toDelete.length;
    return json({ ok: true });
  });
  if (!result.ok) return result;
  const recorded = await admin.rpc("record_refund_cancellation", {
    _order_id: elig.order_id, _user_id: user.id, _reason: reason, _note: note || null,
    _kept_paid: keepPaid, _kept: keptForFee, _amount: difference,
  });
  if (recorded.error) console.error("billing_cancel_reason_record_failed", { userId: user.id });

  // The refund is done. Only now, and only with the separate consent, charge
  // for the tasks the user chose to keep.
  let keepCharge: "none" | "paid" | "failed" | "unknown" = "none";
  if (difference > 0 && !recorded.error) {
    const outcome = await chargeSavedCard(admin, {
      userId: user.id,
      purpose: "cancel_difference",
      amount: difference,
      description: "השארת מטלות לאחר ביטול המנוי",
      meta: { kept: keptForFee.length },
    });
    if (outcome.status === "paid") {
      await markChargePaid(admin, outcome.chargeId, outcome.details);
      keepCharge = "paid";
    } else {
      keepCharge = outcome.status === "failed" || outcome.status === "skipped" ? "failed" : "unknown";
    }
    const finished = await admin.rpc("finish_keep_tasks_charge", { _order_id: elig.order_id, _status: keepCharge });
    if (finished.error) console.error("billing_keep_tasks_finish_failed", { userId: user.id });
    else removed += Number(finished.data ?? 0);
  }
  const keptCount = keepCharge === "failed" ? kept.length - keptForFee.length : kept.length;

  await notifyBilling(admin, user.id, "billing_refunded", {
    amount: refundAmount,
    difference: keepCharge === "paid" ? difference : 0,
    tasks_kept_paid: keepCharge === "paid" ? keptForFee.length : 0,
    tasks_kept: keptCount,
    tasks_removed: removed,
  });

  return json({
    status: "refunded",
    refunded: refundAmount,
    difference_charged: keepCharge === "paid" ? difference : 0,
    keep_charge: keepCharge,
    tasks_kept: keptCount,
    tasks_removed: removed,
  });
});
