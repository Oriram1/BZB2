import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, formatDateTime } from "@/lib/format";
import { invokeFunction } from "@/lib/invokeFunction";
import { toast } from "sonner";

type Dispute = Database["public"]["Functions"]["admin_charge_disputes"]["Returns"][number];
type Outcome = "overcharge_refunded" | "no_overcharge" | "other";

const OUTCOME_LABEL: Record<Outcome, string> = {
  overcharge_refunded: "נמצא חיוב יתר והוחזר",
  no_overcharge: "לא נמצא חיוב יתר",
  other: "אחר",
};

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });

/**
 * Disputes about charges. Each shows the inquiry date (10 business days) and
 * the written-answer date (21). Closing one sends the written answer to the
 * customer. A refund is made with the refund tools first, then recorded here,
 * including any interest and costs staff add.
 */
export function RefundDeadlineAlert({ open }: { open: () => void }) {
  const { data, isError } = useQuery({
    queryKey: ["admin-due-disputes"],
    refetchInterval: 60000,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("due_dispute_count");
      if (error) throw error;
      return data;
    },
  });
  if (!isError && !data) return null;
  return <div role="alert" className="mb-4 rounded-xl border border-destructive p-3 text-sm">
    {isError ? "בדיקת מועדי ההחזרים נכשלה." : `החזרים שמועד הטיפול בהם קרוב או עבר - ${data}`}
    <button type="button" className="ms-2 font-bold underline" onClick={open}>לפניות על חיובים</button>
  </div>;
}

export default function ChargeDisputes() {
  const [items, setItems] = useState<Dispute[]>();
  const [failed, setFailed] = useState(false);
  const [showResolved, setShowResolved] = useState(false);

  async function load(includeResolved = showResolved) {
    const { data, error } = await supabase.rpc("admin_charge_disputes", { _include_resolved: includeResolved });
    setFailed(!!error);
    if (!error) setItems(data);
  }
  useEffect(() => { void load(showResolved); }, [showResolved]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = items?.filter((item) => !item.resolved_at).length ?? 0;

  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">פניות על חיובים{items ? ` (${open} פתוחות)` : ""}</h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowResolved((v) => !v)}>
            {showResolved ? "רק פתוחות" : "כולל שנסגרו"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => load()}>רענון</Button>
        </div>
      </div>
      {failed ? <p role="alert">טעינת הפניות נכשלה</p> : !items ? <p>טוען…</p> : !items.length ? <p>אין פניות על חיובים</p> :
        items.map((item) => <DisputeRow key={item.id} item={item} reload={() => load()} />)}
    </Card>
  );
}

function DisputeRow({ item, reload }: { item: Dispute; reload: () => Promise<void> }) {
  const [outcome, setOutcome] = useState<Outcome>("no_overcharge");
  const [refund, setRefund] = useState("");
  const [proof, setProof] = useState("");
  const [confirmManual, setConfirmManual] = useState(false);
  const total = refund || String(item.credit ?? "");
  const needsProof = item.reserved || (item.credit != null && Number(total) > item.credit);
  const blocked = item.found_at && (
    (!item.mine && !item.credit) || !/^\d+(\.\d{1,2})?$/.test(total) ||
    Number(total) <= 0 || Number(total) < Number(item.credit) ||
    (needsProof && !/^[a-zA-Z0-9][-a-zA-Z0-9_./]{5,79}$/.test(proof.trim()))
  );

  async function mark(manual: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("mark_dispute_overcharge", { _id: item.id, _manual: manual });
    if (error) {
      toast.error("לא ניתן לעדכן. בדקו אם זיכוי כבר נרשם או נמצא בטיפול. אין להעביר כסף לפני בירור.");
    } else {
      setConfirmManual(false);
      toast.success(manual ? "הטיפול הידני נשמר עבורך. לא הועבר כסף." : "מועד ההחזר נקבע. לא הועבר כסף.");
    }
    await reload();
    setBusy(false);
  }
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const now = today();
  const late = !item.resolved_at && item.answer_due < now;
  const inquiryLate = !item.found_at && !item.resolved_at && item.inquiry_due < now;

  async function close() {
    setBusy(true);
    const result = await invokeFunction<{ email_sent: boolean }>("charge-dispute", {
      action: "close", id: item.id, outcome: item.found_at ? "overcharge_refunded" : outcome, answer: answer.trim(),
      refund_amount: item.found_at ? Number(total) : null,
      proof: needsProof ? proof.trim() : undefined,
    });
    setBusy(false);
    if (!result.ok) {
      toast.error(result.code === "proof_used" ? "האסמכתה כבר שימשה להחזר אחר" : result.code === "proof_required" ? "יש לבדוק את סכום הזיכוי והאסמכתה" : result.code === "refund_required" ? "יש להזין את סכום ההחזר" : result.code === "invalid_answer" ? "התשובה צריכה להיות לפחות 10 תווים" : "סגירת הפנייה נכשלה");
      return;
    }
    toast.success(result.data.email_sent ? "הפנייה נסגרה והתשובה נשלחה ללקוח" : "הפנייה נסגרה, אבל המייל ללקוח לא נשלח");
    await reload();
  }

  return (
    <div className="space-y-2 rounded-2xl border border-border p-3 text-sm">
      <p className="font-bold">{item.reference} · {item.user_email ?? "חשבון שנמחק"} · {Number(item.amount)} ₪</p>
      <p className="text-muted-foreground">נפתחה {formatDateTime(item.created_at, item.created_at)} · {item.kind === "order" ? "תשלום מנוי" : "חיוב אחר"}</p>
      <p className="whitespace-pre-wrap">{item.details}</p>
      <p className={late ? "font-bold text-destructive" : inquiryLate ? "font-bold text-amber-700" : ""}>
        בירור עד {formatDate(item.inquiry_due)} · תשובה בכתב עד {formatDate(item.answer_due)}
        {late ? " · מועד התשובה עבר" : inquiryLate ? " · מועד הבירור עבר" : ""}
      </p>
      {item.refund_due && <p className={item.urgent ? "font-semibold text-destructive" : "font-semibold"}>
        חיוב יתר נמצא ב-{formatDateTime(item.found_at!, item.found_at!)} · החזר עד {formatDate(item.refund_due)}
        {item.urgent && (item.refund_due < now ? " · המועד עבר" : " · נדרש טיפול דחוף")}
      </p>}
      {item.resolved_at ? (
        <div className="space-y-1 text-muted-foreground">
          <p>נסגרה {formatDateTime(item.resolved_at, item.resolved_at)} · {OUTCOME_LABEL[item.outcome as Outcome] ?? item.outcome}{item.refund_amount ? ` · הוחזרו ${Number(item.refund_amount)} ₪` : ""}{item.answer_sent_at ? "" : " · התשובה לא נשלחה במייל"}</p>
          {item.proof && <p>אסמכתה ידנית - <bdi>{item.proof}</bdi></p>}
          {item.credit != null && <p>זיכוי מאומת במערכת - {item.credit} ₪</p>}
          <p className="whitespace-pre-wrap">{item.answer}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {!item.found_at ? <>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void mark(false)}>נמצא חיוב יתר - התחלת מעקב</Button>
            <p>הסימון מתחיל מעקב של ארבעה ימי עסקים. הוא אינו מבצע זיכוי.</p>
            <div className="flex flex-wrap gap-3">
              {(["no_overcharge", "other"] as const).map(value => (
                <label key={value} className="flex items-center gap-1">
                  <input type="radio" name={`outcome-${item.id}`} checked={outcome === value} onChange={() => setOutcome(value)} />
                  {OUTCOME_LABEL[value]}
                </label>
              ))}
            </div>
          </> : <>
            {item.credit != null ? <p>זיכוי מאומת במערכת - {item.credit} ₪. אין לזכות שוב. לתוספת ידנית נדרשת אסמכתה.</p>
              : item.reserved ? <p>{item.mine ? "הטיפול הידני שמור לך. ודאו שההחזר בוצע לפני הסגירה." : "הטיפול הידני שמור למנהל אחר. אין לבצע החזר נוסף."}</p>
              : <>
                <p>אין זיכוי מאומת. לאחר זיכוי במערכת לחצו על רענון. לפני העברה חיצונית יש לשמור את הטיפול הידני.</p>
                {!confirmManual ? <Button size="sm" variant="outline" onClick={() => setConfirmManual(true)}>מעבר לטיפול ידני</Button> :
                  <div className="space-y-2 rounded-xl bg-muted p-3">
                    <p>השמירה חוסמת זיכוי נוסף במערכת עבור חיוב זה. רק אתם תוכלו לסגור את הפנייה. ודאו שלא בוצע החזר אחר.</p>
                    <Button size="sm" disabled={busy} onClick={() => void mark(true)}>שמירת הטיפול עבורי</Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmManual(false)}>חזרה</Button>
                  </div>}
              </>}
            {(item.mine || item.credit != null) && <label className="block">סכום שהוחזר בפועל, כולל ריבית והוצאות (₪)
              <Input inputMode="decimal" value={refund || (item.credit ?? "")} onChange={e => setRefund(e.target.value)} />
            </label>}
            {needsProof && item.mine !== false && <label className="block">אסמכתת העברה ידנית - 6 עד 80 תווים באנגלית או ספרות, ללא פרטי כרטיס
              <Input dir="ltr" maxLength={80} value={proof} onChange={e => setProof(e.target.value)} />
            </label>}
          </>}
          <Textarea aria-label="תשובה בכתב ללקוח" placeholder="תשובה מנומקת ללקוח. היא תישלח אליו במייל." rows={3} maxLength={3000} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <Button size="sm" disabled={busy || !!blocked || answer.trim().length < 10} onClick={close}>סגירה ושליחת התשובה</Button>
        </div>
      )}
    </div>
  );
}
