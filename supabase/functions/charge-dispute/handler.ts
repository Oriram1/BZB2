/**
 * Disputes about a charge (an overcharge claim).
 *
 * `open`: the signed-in owner of a charge opens a dispute. They get an email
 * with the reference and the dates the law sets (an inquiry within 10
 * business days, a written answer within 21); staff get an alert.
 * `close`: an admin closes a dispute with a written answer, which is emailed
 * to the customer and kept. A refund is made by staff through the existing
 * refund tools; here it is only recorded and stated in the answer.
 *
 * A failed email never undoes what was stored; the admin screen shows whether
 * the answer was sent.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.100.0";
import { json, type JsonObject } from "../_shared/auth.ts";
import { sendEmail, siteUrl } from "../_shared/email.ts";

type Mail = typeof sendEmail;
const OUTCOMES = ["overcharge_refunded", "no_overcharge", "other"];

const dateHe = (value: string) =>
  new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", year: "numeric" })
    .format(new Date(value));

const knownError = (message: string | undefined, codes: string[]) => codes.find((code) => message?.includes(code));

async function emailOf(admin: SupabaseClient, userId: string | null) {
  if (!userId) return null;
  return (await admin.auth.admin.getUserById(userId)).data.user?.email ?? null;
}

export async function openDispute(
  { admin, userId, body, mail = sendEmail }: { admin: SupabaseClient; userId: string; body: JsonObject; mail?: Mail },
) {
  const kind = body.kind === "order" || body.kind === "charge" ? body.kind : null;
  const id = typeof body.id === "string" ? body.id : "";
  const details = typeof body.details === "string" ? body.details.trim() : "";
  if (!kind || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "invalid_request" }, 400);
  if (details.length < 5 || details.length > 1000) return json({ error: "invalid_details" }, 400);

  const { data, error } = await admin.rpc("open_charge_dispute", { _user_id: userId, _kind: kind, _id: id, _details: details });
  if (error) {
    const code = knownError(error.message, ["not_found", "dispute_already_open", "too_many_disputes"]);
    if (code === "not_found") return json({ error: code }, 404);
    if (code === "too_many_disputes") return json({ error: code }, 429);
    if (code) return json({ error: code }, 409);
    throw error;
  }
  const dispute = data as { id: string; reference: string; created_at: string; amount: number; inquiry_due: string; answer_due: string };

  let emailSent = false;
  try {
    const to = await emailOf(admin, userId);
    if (to) {
      await mail({
        to,
        tag: "charge_dispute_opened",
        content: {
          subject: `קיבלנו את הפנייה על החיוב · ${dispute.reference}`,
          preheader: `נחזור אליכם עד ${dateHe(dispute.answer_due)}`,
          heading: "קיבלנו את הפנייה על החיוב",
          paragraphs: [
            `מספר הפנייה: ${dispute.reference}. הפנייה נקלטה ב-${dateHe(dispute.created_at)} על חיוב של ${Number(dispute.amount)} ₪.`,
            `נברר את החיוב עד ${dateHe(dispute.inquiry_due)}. אם יתברר שחויבתם ביותר מדי, נחזיר את ההפרש. תשובה מנומקת בכתב תישלח אליכם עד ${dateHe(dispute.answer_due)}.`,
            "אפשר להשיב למייל הזה עם פרטים נוספים.",
          ],
          action: { label: "למנוי שלי", url: `${siteUrl()}/subscription` },
        },
      });
      emailSent = true;
      await admin.rpc("mark_charge_dispute_mail", { _id: dispute.id, _which: "confirmation" });
    }
  } catch {
    console.error("charge_dispute_confirmation_failed", { reference: dispute.reference });
  }

  try {
    const { data: admins } = await admin.from("user_roles").select("user_id").eq("role", "admin");
    await Promise.allSettled((admins ?? []).map(async ({ user_id }: { user_id: string }) => {
      const to = await emailOf(admin, user_id);
      if (!to) return;
      await mail({
        to,
        tag: "charge_dispute_admin",
        content: {
          subject: `פנייה חדשה על חיוב · ${dispute.reference}`,
          preheader: `תשובה בכתב עד ${dateHe(dispute.answer_due)}`,
          heading: "פנייה חדשה על חיוב",
          paragraphs: [`פנייה ${dispute.reference}. בירור עד ${dateHe(dispute.inquiry_due)}, תשובה בכתב עד ${dateHe(dispute.answer_due)}. הפרטים בלשונית "ביטולים".`],
          action: { label: "לממשק הניהול", url: `${siteUrl()}/admin` },
        },
      });
    }));
  } catch {
    console.error("charge_dispute_admin_alert_failed", { reference: dispute.reference });
  }

  return json({ reference: dispute.reference, inquiry_due: dispute.inquiry_due, answer_due: dispute.answer_due, email_sent: emailSent });
}

export async function closeDispute(
  { admin, adminId, body, mail = sendEmail }: { admin: SupabaseClient; adminId: string; body: JsonObject; mail?: Mail },
) {
  const id = typeof body.id === "string" ? body.id : "";
  const outcome = typeof body.outcome === "string" && OUTCOMES.includes(body.outcome) ? body.outcome : null;
  const answer = typeof body.answer === "string" ? body.answer.trim() : "";
  const refund = typeof body.refund_amount === "number" && Number.isFinite(body.refund_amount) ? body.refund_amount : null;
  if (!outcome || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "invalid_request" }, 400);
  if (answer.length < 10 || answer.length > 3000) return json({ error: "invalid_answer" }, 400);

  const { data, error } = await admin.rpc("close_charge_dispute", {
    _id: id, _admin: adminId, _outcome: outcome, _refund: refund, _answer: answer,
    ...(typeof body.proof === "string" && body.proof.trim() ? { _proof: body.proof.trim() } : {}),
  });
  if (error) {
    const code = knownError(error.message, ["not_found", "refund_required", "forbidden", "finding_required", "proof_required", "proof_used"]);
    if (code === "forbidden") return json({ error: code }, 403);
    if (code) return json({ error: code }, code === "not_found" ? 404 : 400);
    throw error;
  }
  const closed = data as { id: string; reference: string; user_id: string | null; refund_amount: number | null; answer: string };

  let emailSent = false;
  try {
    const to = await emailOf(admin, closed.user_id);
    if (to) {
      await mail({
        to,
        tag: "charge_dispute_answer",
        content: {
          subject: `תשובה לפנייה על החיוב · ${closed.reference}`,
          preheader: "תשובה לפנייה שלכם",
          heading: "תשובה לפנייה על החיוב",
          paragraphs: [
            ...closed.answer.split(/\n+/).filter(Boolean),
            ...(closed.refund_amount ? [`סך ההחזר: ${Number(closed.refund_amount)} ₪.`] : []),
            `מספר הפנייה: ${closed.reference}. אפשר להשיב למייל הזה.`,
          ],
          action: { label: "למנוי שלי", url: `${siteUrl()}/subscription` },
        },
      });
      emailSent = true;
      await admin.rpc("mark_charge_dispute_mail", { _id: closed.id, _which: "answer" });
    }
  } catch {
    console.error("charge_dispute_answer_failed", { reference: closed.reference });
  }
  return json({ reference: closed.reference, email_sent: emailSent });
}
