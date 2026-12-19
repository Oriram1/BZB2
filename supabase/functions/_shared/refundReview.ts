import { json, type CronContext } from "./auth.ts";

export async function flagRefundReview(admin: CronContext["admin"], claim: string) {
  try {
    const { error } = await admin.rpc("flag_refund_review", { _claim: claim });
    if (error) throw error;
  } catch {
    // The scheduled database check also picks up unfinished claims.
    console.error("refund_review_dispatch_failed", { claim });
  }
}

/** No automatic retries after the order has been claimed, even on a timeout. */
export async function guardedRefund(admin: CronContext["admin"], claim: string, run: () => Promise<Response>) {
  try {
    const response = await run();
    if (!response.ok) await flagRefundReview(admin, claim);
    return response;
  } catch {
    console.error("refund_incomplete", { claim });
    await flagRefundReview(admin, claim);
    return json({ error: "refund_requires_review" }, 502);
  }
}
