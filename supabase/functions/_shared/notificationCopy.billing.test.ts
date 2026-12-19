import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { emailContent, pushPayload } from "./notificationCopy.ts";

Deno.test("card replacement email says what changed without inventing a card suffix", () => {
  const row = { id: "n1", event_type: "billing_plan_changed" as const, data: { kind: "card_updated", card_last4: "2444" }, link: "/subscription" };
  const content = emailContent(row);
  assertEquals(content.subject, "כרטיס האשראי שלכם עודכן");
  assertStringIncludes(content.paragraphs!.join(" "), "2444");
  assertStringIncludes(content.paragraphs!.join(" "), "לא בוצע חיוב");
  const withoutLast4 = emailContent({ ...row, data: { kind: "card_updated", card_last4: "" } });
  assertEquals(withoutLast4.paragraphs!.join(" ").includes("שמסתיים"), false);
});

Deno.test("manual payment approval does not describe a declined card", () => {
  const content = emailContent({ id: "manual", event_type: "task_payment_failed", data: {
    task_name: "test", amount: 8, reason: "manual_payment_required",
  }, link: "/my-tasks?tab=published" });
  assertEquals(content.heading, "המטלה אושרה - נדרש תשלום");
  assertStringIncludes(content.paragraphs!.join(" "), "הכרטיס השמור לא חויב");
  assertEquals(content.paragraphs!.join(" ").includes("נדחה"), false);
});

Deno.test("rejection notices account for prepayment without claiming a completed refund", () => {
  const row = { id: "rejected", event_type: "task_rejected" as const, data: { task_name: "test" }, link: "/my-tasks" };
  const email = emailContent(row);
  for (const text of [[email.preheader, ...email.paragraphs!].join(" "), pushPayload(row).body]) {
    assertStringIncludes(text, "אם שילמתם מראש");
    assertStringIncludes(text, "להחזר מלא");
    assertEquals(text.includes("לא חויבתם"), false);
    assertEquals(text.includes("הוחזר"), false);
  }
});
