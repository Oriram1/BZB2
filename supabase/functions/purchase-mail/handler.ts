import { type CronContext, json } from "../_shared/auth.ts";
import { sendEmail, siteUrl } from "../_shared/email.ts";

type Job = {
  id: string; lease: string; recipient: string | null; message: string | null;
  title: string; lines: string[]; complete: boolean;
};

async function delivery(message: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) throw new Error("server_not_configured");
  const res = await fetch("https://api.resend.com/emails/" + encodeURIComponent(message), {
    headers: { Authorization: "Bearer " + key }, signal: AbortSignal.timeout(10000), redirect: "error",
  });
  if (!res.ok) throw new Error("delivery_unavailable");
  const event = await res.json();
  if (event.id !== message) throw new Error("unexpected_message");
  return String(event.last_event);
}

export async function processJob(job: Job, mail = sendEmail, check = delivery) {
  if (job.message) {
    const event = await check(job.message);
    return ["delivered", "bounced", "failed", "suppressed"].includes(event) ? event : "pending";
  }
  if (!job.recipient) return "failed";
  const { id } = await mail({
    to: job.recipient, tag: "purchase_document", idempotencyKey: "purchase-" + job.id,
    content: {
      subject: "פרטי העסקה ב-BZB - " + job.title, heading: job.title,
      preheader: "פירוט השירות, התשלום ודרכי הביטול",
      paragraphs: job.complete ? job.lines : ["פרטי העסק עדיין חסרים. זהו סיכום חלקי.", ...job.lines],
      action: { label: "למסמכים שלי", url: siteUrl() + "/subscription" },
    },
  });
  if (!id) throw new Error("missing_message_id");
  return { id };
}

export async function dispatch({ admin }: CronContext) {
  const { data, error } = await admin.rpc("claim_purchase_mail");
  if (error || !Array.isArray(data)) return json({ error: "queue_unavailable" }, 500);
  let errors = 0;
  for (const job of data as Job[]) {
    let outcome: string | { id: string };
    try {
      outcome = await processJob(job);
    } catch {
      // Never include the recipient, provider response or document in logs.
      outcome = "retry";
      errors++;
    }
    const result = await admin.rpc("finish_purchase_mail", {
      _lease: job.lease, _message: typeof outcome === "string" ? null : outcome.id,
      _result: typeof outcome === "string" ? outcome : "sent",
    });
    if (result.error) errors++;
  }
  return json({ errors }, errors ? 503 : 200);
}
