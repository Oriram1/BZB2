import { createClient } from "https://esm.sh/@supabase/supabase-js@2.100.0";
import {
  adminClients,
  authenticatedClients,
  isUuid,
  json,
  readJsonObject,
  serviceClient,
  withCors,
} from "../_shared/auth.ts";
import { sendEmail, siteUrl } from "../_shared/email.ts";
import { modelEnabled } from "../_shared/aiPolicy.ts";
import { generateJson } from "../_shared/ai.ts";

const verdicts = ["complete", "needs_review", "missing_information"] as const;

async function recommend(admin: ReturnType<typeof serviceClient>, id: string) {
  const input = await admin.rpc("guardian_review_signals", { request_id: id });
  if (input.error || !input.data) {
    throw new Error("guardian_request_not_pending");
  }
  const result = await generateJson({
    system:
      "בדוק שלמות של בקשת אישור הורה לפי סימונים בלבד. השב complete אם כל המידע הדרוש שלם, missing_information אם חסר מידע, או needs_review כשיש סתירה, שינוי בגרסת הנוסח, או התאמה בין שם ההורה לשם המבקש. ספק reason קצר בעברית. אין להסיק זהות, קשר הורי או תוקף משפטי.",
    contents: [{ role: "user", text: JSON.stringify(input.data.signals) }],
    schema: {
      type: "OBJECT",
      properties: {
        verdict: { type: "STRING", enum: verdicts },
        reason: { type: "STRING" },
      },
      required: ["verdict", "reason"],
    },
    temperature: 0,
  }) as { verdict?: typeof verdicts[number]; reason?: unknown } | null;
  if (
    !result?.verdict || !verdicts.includes(result.verdict) ||
    typeof result.reason !== "string" || !result.reason.trim()
  ) {
    throw new Error("recommendation_unavailable");
  }
  const saved = await admin.rpc("record_guardian_recommendation", {
    request_id: id,
    reviewed_submission: input.data.submitted_at,
    result: {
      verdict: result.verdict,
      reason: result.reason.trim().slice(0, 350),
    },
  });
  if (saved.error) throw new Error("guardian_request_not_pending");
}

declare const EdgeRuntime:
  | { waitUntil(task: Promise<unknown>): void }
  | undefined;

Deno.serve(withCors(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const body = await readJsonObject(req);
    if (body?.action === "invite") {
      const { user, admin } = await authenticatedClients(req);
      if (!user.email_confirmed_at) {
        return json({ error: "email_confirmation_required" }, 403);
      }
      const email = typeof body.email === "string" ? body.email.trim() : "";
      const token = Array.from(
        crypto.getRandomValues(new Uint8Array(32)),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join("");
      const issued = await admin.rpc("issue_guardian_request", {
        account: user.id,
        publish: body.publish !== false,
        email,
        token,
      });
      if (issued.error) return json({ error: issued.error.message }, 400);
      try {
        await sendEmail({
          to: email,
          tag: "guardian_consent",
          content: {
            subject: "בקשה לאישור הורה ב-BZB",
            preheader: "קישור אישי לקריאת הבקשה ולמסירת אישור",
            heading: "בקשה לאישור הורה",
            paragraphs: [
              "התקבלה בקשה לאישור הורה או אפוטרופוס לפעילות בחשבון BZB. הקישור בתוקף ל-48 שעות.",
            ],
            action: {
              label: "לצפייה בבקשה",
              url: `${siteUrl()}/guardian-invitation#${token}`,
            },
          },
        });
      } catch (error) {
        const invalidated = await admin.rpc("fail_guardian_delivery", {
          request_id: issued.data,
          token,
        });
        if (invalidated.error) {
          console.error("guardian_delivery_invalidation_failed");
        }
        throw error;
      }
      return json({ ok: true });
    }
    if (body?.action === "submit") {
      const url = Deno.env.get("SUPABASE_URL");
      const key = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ??
        Deno.env.get("SUPABASE_ANON_KEY");
      if (!url || !key) throw new Error("server_not_configured");
      if (
        typeof body.token !== "string" || !/^[a-f0-9]{64}$/.test(body.token) ||
        typeof body.guardian !== "string" ||
        typeof body.relation !== "string" || body.accepted !== true
      ) {
        return json({ error: "invalid_guardian_declaration" }, 400);
      }
      const submission = await createClient(url, key).rpc(
        "submit_guardian_invitation",
        {
          token: body.token,
          guardian: body.guardian,
          relation: body.relation,
          accepted: body.accepted,
        },
      );
      if (submission.error) {
        return json({ error: submission.error.message }, 400);
      }
      if (!modelEnabled) return json({ ok: true });
      const review = recommend(serviceClient(), submission.data).catch(() => {
        console.error("guardian_recommendation_unavailable");
      });
      if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(review);
      else await review;
      return json({ ok: true });
    }
    if (
      body?.action === "recommend" && typeof body.id === "string" &&
      isUuid(body.id)
    ) {
      const { admin } = await adminClients(req);
      if (!modelEnabled) return json({ error: "recommendation_unavailable" }, 503);
      await recommend(admin, body.id);
      return json({ ok: true });
    }
    return json({ error: "invalid_action" }, 400);
  } catch (error) {
    if (error instanceof Error && error.message === "unauthorized") {
      return json({ error: "unauthorized" }, 401);
    }
    if (error instanceof Error && error.message === "forbidden") {
      return json({ error: "forbidden" }, 403);
    }
    console.error("guardian_consent_operation_failed");
    return json({ error: "guardian_service_unavailable" }, 502);
  }
}));
