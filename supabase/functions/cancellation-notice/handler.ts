/**
 * Public endpoint behind /cancel-transaction: a customer's notice that they
 * cancel a transaction. Works without signing in (consumer protection law,
 * section 14i), so a locked-out customer can still give notice.
 *
 * Receiving the notice is separate from any money decision. The notice is
 * stored first and the customer gets a reference and a timestamp; staff decide
 * about refunds afterwards. A failed email never undoes a stored notice.
 *
 * The ID number is never logged, mailed or echoed back.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.100.0";
import { json, type JsonObject } from "../_shared/auth.ts";
import { type EmailContent, sendEmail, siteUrl } from "../_shared/email.ts";
import { normalizeEmail } from "../_shared/validate.ts";

export type Mailer = (options: { to: string; content: EmailContent; tag?: string }) => Promise<unknown>;

/** Israeli ID check digit (Luhn variant). Shorter numbers are left-padded with zeros. */
export function validIsraeliId(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, "");
  if (!/^\d{5,9}$/.test(digits)) return null;
  const id = digits.padStart(9, "0");
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let step = Number(id[i]) * ((i % 2) + 1);
    if (step > 9) step -= 9;
    sum += step;
  }
  return sum % 10 === 0 ? id : null;
}

export function normalizePhone(raw: unknown): string | null | "invalid" {
  const text = String(raw ?? "").replace(/[\s()-]/g, "");
  if (!text) return null;
  return /^\+?\d{9,15}$/.test(text) ? text : "invalid";
}

const formatter = new Intl.DateTimeFormat("he-IL", {
  dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jerusalem",
});

export async function submitNotice(
  { admin, body, userId, requesterHash, mail = sendEmail }: {
    admin: SupabaseClient; body: JsonObject; userId: string | null; requesterHash: string; mail?: Mailer;
  },
) {
  const fullName = String(body.full_name ?? "").trim().replace(/\s+/g, " ");
  const idNumber = validIsraeliId(String(body.id_number ?? ""));
  const email = normalizeEmail(body.email);
  const phone = normalizePhone(body.phone);
  const details = String(body.details ?? "").trim();

  if (fullName.length < 2 || fullName.length > 100) return json({ error: "invalid_name" }, 400);
  if (!idNumber) return json({ error: "invalid_id_number" }, 400);
  if (!email) return json({ error: "invalid_email" }, 400);
  if (phone === "invalid") return json({ error: "invalid_phone" }, 400);
  if (details.length > 1000) return json({ error: "details_too_long" }, 400);

  const { data, error } = await admin.rpc("submit_cancellation_notice", {
    _user_id: userId, _full_name: fullName, _id_number: idNumber, _email: email,
    _phone: phone, _details: details || null, _requester_hash: requesterHash,
    ...(body.extended_review === true ? { _extended_review: true } : {}),
  });
  if (error) {
    if (error.message?.includes("too_many_notices")) return json({ error: "too_many_notices" }, 429);
    console.error("cancellation_notice_store_failed", { code: error.code });
    return json({ error: "notice_failed" }, 500);
  }
  const notice = data as { id: string; reference: string; created_at: string };
  const receivedAt = formatter.format(new Date(notice.created_at));

  let emailSent = false;
  try {
    await mail({
      to: email,
      tag: "cancellation_notice_received",
      content: {
        subject: `הודעת הביטול התקבלה · ${notice.reference}`,
        preheader: `מספר פנייה ${notice.reference}`,
        heading: "הודעת הביטול התקבלה",
        greeting: `שלום ${fullName},`,
        paragraphs: [
          `קיבלנו את הודעת הביטול שלך ב-${receivedAt}. מספר הפנייה: ${notice.reference}.`,
          "המייל הזה הוא אישור על קבלת ההודעה. הצוות יבדוק את העסקה ויחזור אליך עם פרטי הביטול וההחזר, אם מגיע.",
          "כדאי לשמור את המייל הזה. אם לא ביקשת לבטל, השב למייל הזה.",
        ],
      },
    });
    emailSent = true;
    const marked = await admin.rpc("mark_cancellation_confirmation_sent", { _id: notice.id });
    if (marked.error) console.error("cancellation_confirmation_mark_failed");
  } catch {
    console.error("cancellation_confirmation_failed", { reference: notice.reference });
  }

  // Staff alert. Name and reference only; details stay in the admin screen.
  try {
    const { data: admins } = await admin.from("user_roles").select("user_id").eq("role", "admin");
    await Promise.allSettled((admins ?? []).map(async ({ user_id }: { user_id: string }) => {
      const to = (await admin.auth.admin.getUserById(user_id)).data.user?.email;
      if (!to) return;
      await mail({
        to,
        tag: "cancellation_notice_admin",
        content: {
          subject: `הודעת ביטול חדשה · ${notice.reference}`,
          preheader: "הודעת ביטול ממתינה לטיפול",
          heading: "הודעת ביטול חדשה",
          paragraphs: [`התקבלה הודעת ביטול ב-${receivedAt}, מספר פנייה ${notice.reference}. הפרטים נמצאים בממשק הניהול.`],
          action: { label: "לממשק הניהול", url: `${siteUrl()}/admin` },
        },
      });
    }));
  } catch {
    console.error("cancellation_admin_alert_failed", { reference: notice.reference });
  }

  return json({ reference: notice.reference, created_at: notice.created_at, email_sent: emailSent });
}

export async function hashRequester(req: Request) {
  const ip = req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const salt = Deno.env.get("SUPABASE_URL") ?? "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
