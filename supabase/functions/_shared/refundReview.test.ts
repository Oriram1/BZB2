import { assertEquals } from "jsr:@std/assert@1";
import { guardedRefund } from "./refundReview.ts";
import type { CronContext } from "./auth.ts";

for (const outcome of ["success", "declined", "timeout", "record_error"]) {
  Deno.test("refund guard: " + outcome, async () => {
    const alerts: unknown[] = [];
    const client = {
      rpc(name: string, args: unknown) {
        alerts.push([name, args]);
        return { error: null };
      },
    } as unknown as CronContext["admin"];
    let calls = 0;
    const result = await guardedRefund(client, "reserve", async () => {
      calls++;
      if (outcome === "timeout" || outcome === "record_error") throw new Error(outcome);
      return Response.json({}, { status: outcome === "success" ? 200 : 502 });
    });
    assertEquals(calls, 1);
    assertEquals(result.ok, outcome === "success");
    assertEquals(alerts, outcome === "success" ? [] : [["flag_refund_review", { _claim: "reserve" }]]);
  });
}
