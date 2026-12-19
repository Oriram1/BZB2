import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { processJob } from "./handler.ts";
const job = { id: "example", lease: "lease", recipient: "buyer@example.invalid", message: null,
  title: "מסמך", lines: ["מחיר", "ביטול"], complete: true };
Deno.test("mail preserves the snapshot, delivery polling does not resend", async () => {
  let calls = 0;
  const mail = async (options: Parameters<typeof import("../_shared/email.ts").sendEmail>[0]) => {
    calls++;
    assertEquals(options.content.paragraphs, job.lines);
    assertEquals(options.idempotencyKey, "purchase-example");
    return { id: "msg" };
  };
  assertEquals(await processJob(job, mail), { id: "msg" });
  for (const event of ["sent", "delivered", "bounced"]) {
    assertEquals(await processJob({ ...job, message: "msg" }, mail, () => Promise.resolve(event)), event === "sent" ? "pending" : event);
  }
  assertEquals(calls, 1);
  await assertRejects(() => processJob(job, () => Promise.resolve({ id: null })));
});
