import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/format";
import { toast } from "sonner";

type Notice = Database["public"]["Functions"]["admin_cancellation_notices"]["Returns"][number];

const SUBSCRIPTION_STATUS: Record<string, string> = {
  active: "מנוי פעיל", past_due: "חיוב נכשל", canceled: "מנוי מבוטל", expired: "מנוי שפג",
};

/**
 * Cancellation notices from the public /cancel-transaction form. Closing a
 * notice records what staff did; it never refunds or cancels by itself.
 */
export default function CancellationNotices() {
  const [items, setItems] = useState<Notice[]>();
  const [failed, setFailed] = useState(false);
  const [offset, setOffset] = useState(0);
  const [showHandled, setShowHandled] = useState(false);

  async function load(includeHandled = showHandled) {
    const { data, error } = await supabase.rpc("admin_cancellation_notices", { _include_handled: includeHandled, _offset: offset });
    setFailed(!!error);
    if (!error) setItems(data);
  }
  useEffect(() => { void load(showHandled); }, [showHandled, offset]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = items?.filter((item) => !item.handled_at).length ?? 0;

  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">בקשות ביטול עסקה{items ? ` (${open} פתוחות בעמוד)` : ""}</h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => { setOffset(0); setShowHandled(v => !v); }}>
            {showHandled ? "רק פתוחות" : "כולל שטופלו"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => load()}>רענון</Button>
        </div>
      </div>
      {failed ? <p role="alert">טעינת הבקשות נכשלה</p> : !items ? <p>טוען…</p> : !items.length ? <p>אין בקשות ביטול</p> :
        items.map((item) => <NoticeRow key={item.id} item={item} reload={() => load()} />)}
      <div className="flex gap-2">
        {offset > 0 && <Button variant="outline" onClick={() => setOffset(offset-200)}>הקודם</Button>}
        {items?.length === 200 && <Button variant="outline" onClick={() => setOffset(offset+200)}>הבא</Button>}
      </div>
    </Card>
  );
}

function NoticeRow({ item, reload }: { item: Notice; reload: () => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jerusalem" });
  const [through, setThrough] = useState("");
  const [decision, setDecision] = useState("");
  const action = item.id_legal_hold ? "hold" : decision;
  const valid = action === "hold" || (action === "schedule" && through >= today);

  async function save(mode: string, close = false) {
    setBusy(true);
    const args = { _id: item.id, _action: mode, _keep_through: mode === "schedule" ? through : null };
    const { error } = close
      ? await supabase.rpc("admin_finish_notice", { ...args, _resolution: note.trim() })
      : await supabase.rpc("admin_notice_retention", args);
    if (error) toast.error("השמירה נכשלה. רעננו ובדקו את מצב הפנייה.");
    else {
      setDecision("");
      setThrough("");
      await reload();
    }
    setBusy(false);
  }

  return (
    <div className="space-y-1.5 break-words rounded-xl border p-3 text-sm">
      <p className="font-bold">
        <span dir="ltr">{item.reference}</span> · {formatDateTime(item.created_at, item.created_at)}
        {item.handled_at && <span className="ms-2 font-normal text-muted-foreground">טופלה {formatDateTime(item.handled_at, item.handled_at)}</span>}
      </p>
      {item.extended_review && <p className="rounded-lg bg-muted p-2 font-semibold">
        בקשה לבדיקת תקופת ביטול מורחבת - יש לבדוק זכאות, שיחה עם העסק ומועד קבלת מסמך העסקה.
      </p>}
      <p>{item.full_name} · ת״ז מסתיימת ב-<span dir="ltr">{item.id_number_tail}</span></p>
      <p>
        <a href={`mailto:${item.email}`} className="text-primary hover:underline" dir="ltr">{item.email}</a>
        {item.phone && <> · <a href={`tel:${item.phone}`} className="text-primary hover:underline" dir="ltr">{item.phone}</a></>}
      </p>
      <p>
        {item.user_id
          ? <>שלח/ה מחשבון מחובר · {item.subscription_status ? `${SUBSCRIPTION_STATUS[item.subscription_status] ?? item.subscription_status}${item.plan_id ? ` (${item.plan_id})` : ""}` : "אין מנוי"}</>
          : "נשלח ללא התחברות. יש לאתר את העסקה לפי השם והדוא״ל."}
      </p>
      {item.details && <p className="whitespace-pre-wrap rounded-lg bg-muted p-2">{item.details}</p>}
      <p className="text-muted-foreground">{item.confirmation_sent_at ? "אישור נשלח בדוא״ל" : "אישור בדוא״ל לא נשלח. כדאי לאשר לפונה את קבלת ההודעה."}</p>
      {item.id_removed_at ? <p>מספר הזהות המלא נמחק ב-{formatDateTime(item.id_removed_at, item.id_removed_at)}</p> :
        <div className="space-y-2 rounded-xl bg-muted p-3">
          <p className="font-semibold">שמירת מספר הזהות המלא</p>
          {item.review_due && <p className="font-semibold text-destructive">יש לבדוק מחדש את הצורך בשמירה.</p>}
          {item.id_legal_hold ? <>
            <p>המחיקה מוקפאת עקב מחלוקת משפטית. הסרת ההקפאה אינה מוחקת את המספר.</p>
            <Button disabled={busy} size="sm" variant="outline" onClick={() => save("release")}>הסרת הקפאה</Button>
          </> : <>
            {item.id_delete_after && <p>מחיקה מתוכננת החל מ-{item.id_delete_after.split("-").reverse().join("/")}</p>}
            <label className="block">החלטה לגבי שמירת המספר
              <select className="mt-1 block w-full rounded-lg border bg-background p-2" value={decision} onChange={e => setDecision(e.target.value)}>
                <option value="">בחרו אפשרות</option>
                <option value="schedule">קביעת מועד מחיקה</option>
                <option value="hold">הקפאה עקב מחלוקת משפטית</option>
              </select>
            </label>
            {decision === "schedule" && <label className="block">יום שמירה אחרון, כולל
              <Input type="date" min={today} value={through} onChange={e => setThrough(e.target.value)} />
              אם אין עוד צורך במספר, בחרו בהיום. המספר יימחק בהרצה היומית הבאה אחרי התאריך שנבחר.
            </label>}
            {item.handled_at && <Button size="sm" disabled={busy || !valid} onClick={() => save(action)}>שמירת החלטה</Button>}
            {!item.handled_at && decision === "hold" && <Button size="sm" variant="outline" disabled={busy} onClick={() => save("hold")}>הקפאה ללא סגירה</Button>}
          </>}
          {item.review_due && (item.id_legal_hold || !item.handled_at || item.id_delete_after) &&
            <Button size="sm" variant="outline" disabled={busy} onClick={() => save("review")}>בדקתי, השמירה עדיין נדרשת</Button>}
        </div>}
      {item.handled_at ? (
        <p>תוצאה: {item.resolution}</p>
      ) : (
        <>
          <p>הביטול או ההחזר מתבצעים בנפרד (מסך המנויים או החזר עסקה). לאחר הטיפול והמענה לפונה יש לתעד ולסגור.</p>
          <Input aria-label="תוצאת הטיפול" placeholder="מה בוצע, ללא מספר זהות או פרטי תשלום" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button size="sm" disabled={busy || !valid || note.trim().length < 3} onClick={() => save(action, true)}>תיעוד וסגירת הבקשה</Button>
        </>
      )}
    </div>
  );
}
