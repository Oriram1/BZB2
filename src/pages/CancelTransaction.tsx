import { extendedCancellation } from "@/lib/extendedCancellation";
import { MerchantDetails } from "@/components/billing/PurchaseDocuments";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { invokeFunction } from "@/lib/invokeFunction";
import { formatDateTime } from "@/lib/format";
import { ROUTES } from "@/lib/routes";
import { SUPPORT_EMAIL } from "@/lib/businessContact";

type Receipt = { reference: string; created_at: string; email_sent: boolean };

const ERRORS: Record<string, string> = {
  invalid_name: "יש למלא שם מלא.",
  invalid_id_number: "מספר תעודת הזהות אינו תקין.",
  invalid_email: "כתובת הדוא״ל אינה תקינה.",
  invalid_phone: "מספר הטלפון אינו תקין.",
  details_too_long: "פרטי העסקה ארוכים מדי (עד 1,000 תווים).",
  too_many_notices: "נשלחו כמה הודעות בזמן קצר. אפשר לנסות שוב בעוד שעה או לפנות בדוא״ל.",
};

/**
 * Cancellation notice (consumer protection law, section 14i). Reachable
 * without signing in. Receiving the notice is separate from the refund
 * decision: the customer gets a reference and a timestamp right away.
 * No frame for this screen in the redesign file: it follows the text pages.
 */
const CancelTransaction = () => {
  const { user } = useAuth();
  const [form, setForm] = useState({
    full_name: "", id_number: "", email: user?.email ?? "", phone: "", details: "", website: "", extended_review: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await invokeFunction<Receipt>("cancellation-notice", form);
    setBusy(false);
    if (result.ok) {
      setReceipt(result.data);
      setForm((prev) => ({ ...prev, id_number: "" }));
    } else {
      setError(ERRORS[result.code] ?? "ההודעה לא נשלחה. אפשר לנסות שוב או לשלוח את ההודעה בדוא״ל.");
    }
  };

  return (
    <div className="figma min-h-screen bg-background relative isolate" dir="rtl">
      <div
        className="fixed inset-x-0 bottom-0 top-[64px] pointer-events-none -z-10"
        style={{ background: "linear-gradient(180deg, #FCE9E2 0%, #F4F4F5 37%, #F4F4F5 79%, #FCE9E2 100%)" }}
        aria-hidden="true"
      />
      <PageHeader variant="figma" centerTitle titleIsPageHeading title="ביטול עסקה" />
      <div className="max-w-3xl mx-auto px-4 py-5">
        <div className="rounded-[14px] bg-card shadow-card px-[14px] py-6 md:p-10 space-y-6 text-foreground leading-relaxed">
          {receipt ? (
            <section aria-live="polite" className="space-y-3">
              <h2 className="text-lg font-semibold">הודעת הביטול התקבלה</h2>
              <p>
                מספר פנייה: <strong dir="ltr">{receipt.reference}</strong>
                <br />
                מועד קבלה: {formatDateTime(receipt.created_at, receipt.created_at)}
              </p>
              <p>
                {receipt.email_sent
                  ? "שלחנו אישור לכתובת הדוא״ל שמסרת."
                  : "האישור בדוא״ל לא נשלח, אבל ההודעה נשמרה. כדאי לשמור את מספר הפנייה."}
                {" "}הצוות יבדוק את העסקה ויחזור אליך עם פרטי הביטול וההחזר, אם מגיע.
              </p>
              {user && (
                <p className="text-sm text-muted-foreground">
                  מנוי פעיל אפשר לבטל גם ישירות ב<Link to={ROUTES.subscription} className="text-primary hover:underline">״המנוי שלי״</Link>.
                </p>
              )}
            </section>
          ) : (
            <>
              <section className="space-y-2">
                <p>
                  כאן אפשר להודיע על ביטול עסקה, גם בלי להתחבר לחשבון. מיד לאחר השליחה יוצגו מספר פנייה ומועד קבלה, ויישלח אישור בדוא״ל.
                </p>
                <p className="text-sm text-muted-foreground">
                  קבלת ההודעה אינה ההחלטה על ההחזר. הצוות בודק את העסקה, ואם מגיע החזר הוא יבוצע לפי התקנון והדין.
                </p>
              </section>

              <form onSubmit={submit} className="space-y-4" noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="cancel-name">שם מלא</Label>
                  <Input id="cancel-name" autoComplete="name" required maxLength={100} value={form.full_name} onChange={set("full_name")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cancel-id">מספר תעודת זהות</Label>
                  <Input aria-describedby="identity-use" id="cancel-id" inputMode="numeric" autoComplete="off" required maxLength={10} dir="ltr" value={form.id_number} onChange={set("id_number")} />
                  <p id="identity-use" className="text-sm text-muted-foreground">המספר נדרש לפי חוק להודעת הביטול ונשמר מוצפן. לצוות מוצגות רק שלוש הספרות האחרונות. אין לרשום את המספר שוב בפרטי העסקה.</p>
                  <p className="text-xs text-muted-foreground">נדרש לזיהוי ההודעה לפי החוק. נשמר רק לטיפול בפנייה ואינו נשלח בדוא״ל.</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cancel-email">דוא״ל לאישור</Label>
                  <Input id="cancel-email" type="email" autoComplete="email" required dir="ltr" value={form.email} onChange={set("email")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cancel-phone">טלפון (לא חובה)</Label>
                  <Input id="cancel-phone" type="tel" autoComplete="tel" dir="ltr" value={form.phone} onChange={set("phone")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cancel-details">איזו עסקה לבטל (לא חובה)</Label>
                  <Textarea id="cancel-details" maxLength={1000} rows={3} placeholder="למשל: מנוי רבעוני מתאריך 1.12, או פרסום מטלה מסוימת" value={form.details} onChange={set("details")} />
                </div>
                <div className="space-y-1.5">
                  <label className="flex cursor-pointer items-start gap-2 text-sm font-semibold">
                    <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={form.extended_review}
                      onChange={(event) => setForm({ ...form, extended_review: event.target.checked })}
                      aria-describedby="extended-info" />
                    אבקש לבדוק זכאות לתקופת ביטול של עד ארבעה חודשים (לא חובה)
                  </label>
                  <p id="extended-info" className="text-sm text-muted-foreground">
                    הסימון מעביר את הבקשה לבדיקה ידנית. אין צורך לפרט מצב רפואי או לצרף מסמכים.
                  </p>
                  <details className="text-sm">
                    <summary className="cursor-pointer font-medium underline">למי זה מתאים?</summary>
                    <p className="mt-2">{extendedCancellation}</p>
                  </details>
                </div>
                {/* Honeypot: hidden from people, filled by bots. */}
                <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={form.website} onChange={set("website")} />
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                <Button type="submit" disabled={busy} className="min-h-12 rounded-full px-6">
                  {busy ? "שולחים…" : "שליחת הודעת ביטול"}
                </Button>
              </form>
            </>
          )}

          <section className="space-y-2 border-t border-border pt-6">
            <h2 className="text-lg font-semibold">דרכים נוספות להודיע על ביטול</h2>
          <MerchantDetails contact />
            <ul className="list-disc ps-5 space-y-1">
              <li>
                דוא״ל: <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary hover:underline" dir="ltr">{SUPPORT_EMAIL}</a>
              </li>
              <li>משתמשים מחוברים יכולים לבטל מנוי גם ב״המנוי שלי״.</li>
            </ul>
            <p className="text-sm text-muted-foreground">
              בכל דרך, יש לציין שם מלא ומספר תעודת זהות, ורצוי גם את פרטי העסקה. הפירוט המלא בסעיף ״ביטול והחזרים״ ב<Link to={ROUTES.terms} className="text-primary hover:underline">תקנון</Link>.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};

export default CancelTransaction;
