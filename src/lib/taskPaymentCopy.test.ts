import { expect, it } from "vitest";
import { notificationLine } from "./notificationCopy";
import { publicationPaymentTiming, rejectedTaskNotice } from "./taskPaymentCopy";

it("explains both payment timings before checkout", () => {
  expect(publicationPaymentTiming).toContain("רק לאחר אישור המטלה");
  expect(publicationPaymentTiming).toContain("משלמים מראש");
  expect(publicationPaymentTiming).toContain("בקשה להחזר מלא");
});

it("does not mistake a rejected prepaid task for an uncharged card", () => {
  expect(rejectedTaskNotice(true, true)).toContain("להחזר מלא");
  expect(rejectedTaskNotice(true, false)).toContain("בדיקת ההחזר");
  expect(rejectedTaskNotice(false, false)).toContain("לא חויב");
  const { body } = notificationLine({
    id: "rejected", event_type: "task_rejected", data: { task_name: "בדיקה" },
    read_at: null, created_at: "2026-12-18", link: "/my-tasks",
  });
  expect(body).toContain("אם שילמתם מראש");
  expect(body).not.toContain("לא חויבתם");
});
