import { modelEnabled } from "../../../supabase/functions/_shared/aiPolicy";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Functions = Database["public"]["Functions"];
type Limit = Functions["get_role_age_limits"]["Returns"][number];
type Request = Functions["admin_guardian_requests"]["Returns"][number];

function AgeLimitForm({ limit }: { limit: Limit }) {
  const [minimum, setMinimum] = useState(String(limit.min_age));
  const [maximum, setMaximum] = useState(limit.max_age == null ? "" : String(limit.max_age));
  const [saving, setSaving] = useState(false);

  return <form className="space-y-3 rounded-xl border p-4" onSubmit={async (event) => {
    event.preventDefault();
    setSaving(true);
    const { error } = await supabase.rpc("save_role_age_limit", {
      target: limit.role, minimum: Number(minimum), maximum: maximum === "" ? null : Number(maximum),
    });
    setSaving(false);
    if (error) toast.error("טווח הגילים לא נשמר");
    else toast.success("טווח הגילים נשמר");
  }}>
    <h3 className="font-semibold">{limit.role === "bee" ? "מבצעי מטלות" : "מציעי מטלות"}</h3>
    <div className="grid grid-cols-2 gap-3">
      <Label>גיל מינימום<Input type="number" required min={13} max={120} value={minimum} onChange={(e) => setMinimum(e.target.value)} /></Label>
      <Label>גיל מקסימום<Input type="number" min={minimum} max={120} value={maximum} onChange={(e) => setMaximum(e.target.value)} placeholder="ללא מגבלה נוספת" /></Label>
    </div>
    <Button disabled={saving}>שמירת טווח</Button>
  </form>;
}

export function RoleAgePanel() {
  const [limits, setLimits] = useState<Limit[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    void supabase.rpc("get_role_age_limits").then(({ data, error }) => {
      if (error) setLoadFailed(true);
      else setLimits(data);
    });
  }, []);

  return <section className="space-y-4" aria-label="טווחי גיל לפי תפקיד">
    <h2 className="text-xl font-bold">טווחי גיל לפי תפקיד</h2>
    <p>הטווחים מופיעים במדיניות הפרטיות וחלים גם על מועמדויות ופרסומים חדשים בחשבונות קיימים. שני קצות הטווח כלולים.</p>
    {loadFailed && <p role="alert">לא הצלחנו לטעון את טווחי הגילים.</p>}
    {!limits && !loadFailed && <p role="status">טוענים טווחי גילים...</p>}
    <div className="grid gap-4 sm:grid-cols-2">
      {limits?.map((limit) => <AgeLimitForm key={limit.role} limit={limit} />)}
    </div>
  </section>;
}

function GuardianReview({ request, onChange }: { request: Request; onChange: () => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const recommendationLabels: Record<string, string> = {
    complete: "נראה תקין", needs_review: "דורש בדיקה", missing_information: "מידע חסר",
  };
  async function decide(approve: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("admin_decide_guardian_request", { request_id: request.id, approve, reason });
    if (error) toast.error(error.message === "role_age_restricted" ? "המבקש כבר מחוץ לטווח הגילים לתפקיד" : "ההחלטה לא נשמרה");
    else toast.success(approve ? "הבקשה אושרה" : "הבקשה נדחתה");
    await onChange();
    setBusy(false);
  }

  return <article className="space-y-3 rounded-xl border p-4">
    <h3 className="font-semibold">{request.applicant}</h3>
    <p>{request.guardian_name} ({request.relationship === "parent" ? "הורה" : "אפוטרופוס"})</p>
    <p className="break-words"><bdi>{request.guardian_email}</bdi></p>
    <p>ההצהרה התקבלה דרך הקישור שנשלח לכתובת זו. יש לבדוק את הקשר למבקש לפני האישור.</p>
    <details>
      <summary className="cursor-pointer">נוסח האישור שנחתם (גרסה {request.terms_version})</summary>
      <p className="mt-2 whitespace-pre-wrap break-words">{request.terms}</p>
    </details>
    {modelEnabled && <>
    <p aria-live="polite">{unavailable ? "המלצת AI אינה זמינה כרגע. אפשר להמשיך לבדיקה ידנית." : request.recommendation
      ? `המלצת AI: ${recommendationLabels[request.recommendation.verdict]} - ${request.recommendation.reason}`
      : "אין עדיין המלצת AI. אפשר לבדוק ידנית."}</p>
    <Button variant="outline" disabled={busy} onClick={async () => {
      setBusy(true);
      const { error } = await supabase.functions.invoke("guardian-consent", { body: { action: "recommend", id: request.id } });
      setUnavailable(Boolean(error));
      if (!error) await onChange();
      setBusy(false);
    }}>{request.recommendation ? "בדיקה חוזרת עם AI" : "קבלת המלצת AI"}</Button>
    </> }
    <Label className="block">סיבה לדחייה<Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Label>
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} onClick={() => void decide(true)}>אישור הבקשה</Button>
      <Button variant="destructive" disabled={busy || !reason.trim()} onClick={() => void decide(false)}>דחיית הבקשה</Button>
    </div>
  </article>;
}

export function GuardianAdminPanel() {
  const [threshold, setThreshold] = useState("");
  const [terms, setTerms] = useState("");
  const [requests, setRequests] = useState<Request[]>();
  const [saving, setSaving] = useState(false);
  const loadRequests = useCallback(async () => {
    const result = await supabase.rpc("admin_guardian_requests");
    if (result.error) toast.error("לא הצלחנו לטעון בקשות");
    else setRequests(result.data);
  }, []);

  useEffect(() => {
    void supabase.rpc("admin_guardian_policy").then(({ data, error }) => {
      if (error) toast.error("לא הצלחנו לטעון את הגדרות האישור");
      else {
        setThreshold(String(data.required_under));
        setTerms(data.terms ?? "");
      }
    });
    void loadRequests();
  }, [loadRequests]);

  return <section className="space-y-5" aria-label="אישורי הורים">
    <h2 className="text-xl font-bold">אישורי הורים</h2>
    <form className="space-y-3 rounded-xl border p-4" onSubmit={async (event) => {
      event.preventDefault();
      setSaving(true);
      const { error } = await supabase.rpc("save_guardian_policy", { threshold: Number(threshold), consent_terms: terms });
      setSaving(false);
      if (error) toast.error("הגדרות האישור לא נשמרו");
      else toast.success("הגדרות האישור נשמרו");
    }}>
      <Label>מציעי מטלות צריכים אישור מתחת לגיל<Input type="number" min={13} max={121} required value={threshold} onChange={(e) => setThreshold(e.target.value)} /></Label>
      <Label>נוסח ההסכמה שאושר לפרסום<Textarea rows={5} minLength={20} maxLength={8000} value={terms} onChange={(e) => setTerms(e.target.value)} /></Label>
      <p className="text-sm">השאירו את הנוסח ריק עד לאישורו. שליחת בקשות זמינה לאחר שמירת נוסח.</p>
      <Button disabled={saving || threshold === ""}>שמירת הגדרות אישור</Button>
    </form>
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-semibold">בקשות שממתינות להחלטה</h3>
      <Button variant="outline" onClick={() => void loadRequests()}>רענון</Button>
    </div>
    {requests?.length === 0 && <p>אין בקשות שממתינות להחלטה.</p>}
    {requests?.map((request) => <GuardianReview key={request.id} request={request} onChange={loadRequests} />)}
  </section>;
}
