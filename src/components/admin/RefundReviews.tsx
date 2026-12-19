import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDate, formatCurrency } from "@/lib/format";
import { toast } from "sonner";

export default function RefundReviews() {
  const [items, setItems] = useState<Review[]>();
  const [failed, setFailed] = useState(false);
  async function load() {
    const { data, error } = await supabase.rpc("admin_refund_reviews");
    setFailed(!!error);
    if (!error) setItems(data);
  }
  useEffect(() => { void load(); }, []);
  return <Card className="space-y-3 p-5">
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-bold">בקשות לבדיקת החזר</h2>
      <Button variant="outline" size="sm" onClick={load}>רענון</Button>
    </div>
    {failed ? <p role="alert">טעינת הפניות נכשלה</p> : !items ? <p>טוען…</p> : !items.length ? <p>אין פניות פתוחות</p> :
      items.map((item) => <ReviewRow key={item.id} item={item} reload={load} />)}
  </Card>;
}

const REASON_LABEL: Record<string, string> = { regret: "חרטה", service_problem: "בעיה בשירות", other: "אחר" };

type Review = import("@/integrations/supabase/types").Database["public"]["Functions"]["admin_refund_reviews"]["Returns"][number];

function ReviewRow({item, reload}: {item: Review; reload: () => Promise<void>}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function close() {
    setBusy(true);
    const { error } = await supabase.rpc("admin_close_refund_review", {_id:item.id, _resolution:note.trim()});
    if (error) toast.error("סגירת הפנייה נכשלה");
    else await reload();
    setBusy(false);
  }
  return <div className="space-y-2 break-words rounded-xl border p-3 text-sm">
    <p className="font-bold">פנייה מיום {formatDate(item.requested_at)} · {formatCurrency(item.amount)}</p>
    {item.refund_alert && <p role="alert" className="rounded-lg bg-destructive/10 p-2 font-bold text-destructive">
      נדרשת בדיקה מול חברת הסליקה. אין לבצע זיכוי נוסף לפני אימות התוצאה.
    </p>}
    <p>עסקה {item.order_id}</p>
    <p>משתמש {item.user_id ?? "חשבון שנמחק"}</p>
    <p>{item.kind === "initial" ? "רכישה" : "חידוש"} · {item.paid_at && formatDate(item.paid_at)} · {item.status === "refunded" ? "זוכה" : "שולם"}</p>
    {item.refunded_amount != null && <p>החזר שנרשם על חיוב המנוי {formatCurrency(item.refunded_amount)}</p>}
    <p>קבלת מסמך העסקה {item.received_at ? formatDate(item.received_at) : "לא תועדה"}</p>
    {item.reason && <p>סיבת ביטול: {REASON_LABEL[item.reason] ?? item.reason}{item.reason === "service_problem" ? " · אין לנכות דמי ביטול" : ""}</p>}
    {item.keep_charge === "unknown" && <p>חיוב השארת מטלות במצב לא ברור. יש לבדוק בסליקה לפני כל פעולה.</p>}
    <p>יש לסגור רק לאחר טיפול ומענה לפונה. הסגירה אינה מבצעת זיכוי או ביטול.</p>
    <Input aria-label="תוצאת הבדיקה" placeholder="תוצאת הבדיקה ללא פרטי תשלום" maxLength={300} value={note} onChange={e=>setNote(e.target.value)} />
    <Button disabled={busy || note.trim().length < 3} onClick={close}>תיעוד וסגירת הפנייה</Button>
  </div>;
}
