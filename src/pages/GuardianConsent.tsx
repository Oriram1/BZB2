import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { HOME_PATH, homePathFor, registerPath, ROUTES } from "@/lib/routes";

type Status = Database["public"]["Functions"]["my_guardian_status"]["Returns"];
type Invitation = Database["public"]["Functions"]["read_guardian_invitation"]["Returns"];

function ConsentLayout({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <AuthLayout headerTitle={title} width="max-w-xl">
      <section className="space-y-4 rounded-[20px] border border-[#E5E1DB] bg-card p-5 text-right text-sm leading-6 text-[#251E18] shadow-[0_8px_24px_rgba(37,30,24,0.06)] sm:p-6">
        {children}
      </section>
    </AuthLayout>
  );
}

export default function GuardianConsent() {
  const { user, loading, refreshUserState } = useAuth();
  const navigate = useNavigate();
  const participation = new URLSearchParams(useLocation().search).get("action") === "participate";
  const [birthDate, setBirthDate] = useState("");
  const [status, setStatus] = useState<Status>();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [sent, setSent] = useState(false);
  const reload = useCallback(async () => {
    const result = await supabase.rpc("my_guardian_status");
    if (result.error) setFailure("לא הצלחנו לטעון את הבקשה.");
    else if (typeof result.data?.can_participate !== "boolean") setFailure("בדיקת אישור ההורה אינה זמינה כרגע.");
    else setStatus(result.data);
  }, []);
  useEffect(() => { if (user) void reload(); }, [reload, user]);

  if (!loading && !user) return <Navigate to={ROUTES.login} state={{ from: participation ? ROUTES.participationConsent : ROUTES.guardianConsent }} replace />;
  const ready = participation ? status?.can_participate : status?.active && status.can_participate;
  const eligible = participation ? status?.has_birth_date : status?.eligible;
  const required = participation ? !ready : status?.required;
  const allowInvite = eligible && required && status?.configured && !ready && status.status !== "approved" && status.status !== "awaiting_admin";

  return <ConsentLayout title="אישור הורה לפעילות בחשבון">
    {failure && <p role="alert">{failure}</p>}
    {sent && !ready && <p role="status">הקישור נשלח לכתובת שהזנת.</p>}
    {!status && !failure && <p role="status">טוענים את פרטי הבקשה...</p>}
    {status && required && !ready && <p>מתחת לגיל 18 חובה שיהיה הורה או אפוטרופוס מקושר לחשבון, גם לביצוע מטלות וגם להצעת מטלות. הקישור מושלם לאחר שההורה או האפוטרופוס אישר בקישור האישי שנשלח אליו וצוות BZB אישר את הבקשה. לפני כן אפשר להירשם ולצפות במטלות, אך לא להגיש מועמדות, לפרסם מטלה או להתכתב בצ׳אט. אישור הורה אינו מחליף את דרישת הגיל המינימלי לכל תפקיד.</p>}
    {ready && <p role="status">האישור הושלם. אפשר להמשיך בפעילות בחשבון.</p>}
    {status && !ready && <>
      {participation && !status.tasker_age_known && <form className="space-y-3" onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setFailure("");
        const result = await supabase.rpc("set_my_birth_date", { _birth_date: birthDate });
        if (result.error) setFailure("לא ניתן לשמור את תאריך הלידה. כדאי לבדוק את התאריך או לפנות לתמיכה.");
        else await reload();
        setBusy(false);
      }}>
        <Label className="block space-y-2 text-right font-medium text-[#251E18]">כדי לבדוק אם נדרש אישור, יש להזין תאריך לידה. תיקון לאחר השמירה אפשרי רק דרך התמיכה.
          <Input className="mt-2" type="date" required value={birthDate} onChange={(event) => setBirthDate(event.target.value)} />
        </Label>
        <Button className="w-full rounded-full" disabled={busy}>שמירת תאריך לידה</Button>
      </form>}
      {!participation && !status.tasker_age_known && <p>חסר תאריך לידה. אפשר להוסיף אותו ב<Link className="underline" to={registerPath("tasker")}>מסך הוספת התפקיד</Link>.</p>}
      {!participation && status.has_birth_date && !eligible && <p>הגיל מחוץ לטווח להצעת מטלות.</p>}
      {eligible && required && <>
        {status.status === "awaiting_admin" && <p>ההורה מסר אישור. הבקשה ממתינה להחלטת מנהל.</p>}
        {status.status === "awaiting_guardian" && <p>{status.expires_at && new Date(status.expires_at).getTime() < Date.now()
          ? "תוקף הקישור פג. אפשר לבקש קישור חדש."
          : "הבקשה ממתינה לאישור ההורה."}</p>}
        {status.status === "rejected" && <p>הבקשה דורשת תיקון. {status.reason}</p>}
        {!status.configured && status.status !== "awaiting_admin" && <p>שליחת אישורי הורים עדיין אינה זמינה. אפשר לפנות לצוות BZB.</p>}
      </>}
    </>}
    {!participation && (ready || (eligible && (!required || status?.status === "approved"))) && <Button disabled={busy} onClick={async () => {
      setBusy(true);
      setFailure("");
      const result = await supabase.rpc("switch_my_role", { target_role: "tasker" });
      if (result.error) {
        setFailure("לא הצלחנו להפעיל את התפקיד. כדאי לבדוק את סטטוס הבקשה ולנסות שוב.");
        await reload();
        setBusy(false);
      } else {
        await refreshUserState();
        navigate(homePathFor("tasker"), { replace: true });
      }
    }}>מעבר להצעת מטלות</Button>}
    {allowInvite && <form className="space-y-3" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      setFailure("");
      setSent(false);
      const result = await supabase.functions.invoke("guardian-consent", { body: { action: "invite", email, publish: !participation } });
      if (result.error) {
        const response = result.error.context;
        const body = response instanceof Response ? await response.json().catch(() => null) : null;
        setFailure(body?.error === "guardian_request_already_pending" ? "כבר ביקשת קישור לאחרונה. אפשר לנסות שוב בעוד שתי דקות."
          : body?.error === "invalid_guardian_contact" ? "יש להזין כתובת אימייל תקינה של ההורה, שונה מכתובת החשבון שלך."
          : "שליחת הקישור לא הושלמה. כדאי לבדוק את הכתובת ולנסות שוב.");
      } else setSent(true);
      await reload();
      setBusy(false);
    }}>
      <Label htmlFor="guardian-email">כתובת האימייל של ההורה או האפוטרופוס</Label>
      <Input id="guardian-email" type="email" dir="ltr" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
      <Button disabled={busy}>{status.status === "awaiting_guardian" ? "שליחת קישור חדש" : "שליחת קישור להורה"}</Button>
    </form>}
    <div className="flex flex-wrap items-center gap-4">
      {status?.status && !ready && <Button variant="outline" disabled={busy} onClick={() => { setFailure(""); void reload(); }}>בדיקה אם ההורה אישר</Button>}
      <Link className="underline" to={HOME_PATH}>לצפייה במטלות</Link>
    </div>
  </ConsentLayout>;
}

export function GuardianInvitation() {
  const { hash } = useLocation();
  return <GuardianInvitationForm key={hash} token={hash.slice(1)} />;
}

function GuardianInvitationForm({ token }: { token: string }) {
  const [invitation, setInvitation] = useState<Invitation>();
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [relation, setRelation] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    if (!/^[a-f0-9]{64}$/.test(token)) {
      setLoaded(true);
      return;
    }
    void supabase.rpc("read_guardian_invitation", { token }).then(({ data, error }) => {
      if (error) setFailure("לא הצלחנו לטעון את האישור. אפשר לרענן ולנסות שוב.");
      else setInvitation(data);
      setLoaded(true);
    });
  }, [token]);

  return <ConsentLayout title="אישור הורה או אפוטרופוס">
    {failure && <p role="alert">{failure}</p>}
    {!loaded && <p role="status">טוענים את האישור...</p>}
    {loaded && !invitation && !failure && <p>הקישור אינו תקף. אפשר לבקש מהמשתמש לשלוח קישור חדש.</p>}
    {submitted ? <p role="status">האישור נשלח לצוות BZB וממתין לבדיקה.</p> : invitation && <form className="space-y-4" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      setFailure("");
      const declaration = { token, guardian: name, relation, accepted };
      const edge = await supabase.functions.invoke("guardian-consent", { body: { action: "submit", ...declaration } });
      const error = edge.error ? (await supabase.rpc("submit_guardian_invitation", declaration)).error : null;
      setBusy(false);
      if (error) setFailure(error.message === "guardian_invitation_invalid"
        ? "הקישור פג או שכבר נשלח באמצעותו אישור." : "לא הצלחנו לשלוח את האישור. כדאי לבדוק את הפרטים ולנסות שוב.");
      else {
        setSubmitted(true);
        window.history.replaceState(window.history.state, "", window.location.pathname);
      }
    }}>
      <p>בקשה לאישור פעילות עבור <strong>{invitation.applicant}</strong></p>
      <p className="whitespace-pre-wrap break-words rounded-xl bg-muted p-4">{invitation.terms}</p>
      <Label>שם מלא של ההורה או האפוטרופוס<Input required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></Label>
      <Label className="block">קשר למבקש
        <select className="mt-1 block min-h-10 w-full rounded-md border bg-background px-2" required value={relation} onChange={(event) => setRelation(event.target.value)}>
          <option value="">בחירת אפשרות</option>
          <option value="parent">הורה</option>
          <option value="legal_guardian">אפוטרופוס</option>
        </select>
      </Label>
      <Link className="underline" to={ROUTES.terms}>קריאת התקנון</Link>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" required checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />קראתי את הנוסח המוצג כאן ואני מאשר/ת את השתתפות הקטין בהתאם לתנאים אלה.</label>
      <Button disabled={busy}>שליחת האישור</Button>
    </form>}
  </ConsentLayout>;
}
