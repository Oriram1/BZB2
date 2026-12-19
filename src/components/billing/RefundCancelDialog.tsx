import { MerchantDetails } from "./PurchaseDocuments";
import { useEffect, useMemo, useState } from "react";
import { paymentErrorText } from "@/lib/paymentErrors";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { formatNis } from "@/lib/format";
import { toast } from "sonner";
import {
  confirmRefundCancellation,
  previewRefundCancellation,
  type CancelPreview,
  type CancelReason,
} from "@/lib/billing";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
};

const REASONS: { value: CancelReason; label: string }[] = [
  { value: "regret", label: "התחרטתי" },
  { value: "service_problem", label: "בעיה בשירות (תקלה, לא תאם למה שהוצג, לא סופק)" },
  { value: "other", label: "סיבה אחרת" },
];

/**
 * Cancelling an eligible order, with a full refund.
 *
 * The refund never depends on another charge. Open tasks nobody took are
 * removed, unless the person separately chooses to keep some of them for the
 * task fee each; that charge is made only after the refund, and if it fails the
 * refund stands and those tasks are removed. The first task ever published and
 * any task a worker already took stay without charge. The reason is optional
 * and never changes the amount.
 */
export default function RefundCancelDialog({ open, onOpenChange, onDone }: Props) {
  const [preview, setPreview] = useState<CancelPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [keepPaid, setKeepPaid] = useState(false);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [reasonNote, setReasonNote] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setKeepPaid(false);
    setKept(new Set());
    setReason(null);
    setReasonNote("");
    void previewRefundCancellation().then((result) => {
      if (!active) return;
      setLoading(false);
      if (!result.ok) {
        toast.error(paymentErrorText(result.code));
        onOpenChange(false);
        return;
      }
      setPreview(result.data);
    });
    return () => {
      active = false;
    };
  }, [open, onOpenChange]);

  const optional = useMemo(() => preview?.tasks.filter((task) => !task.locked && !task.is_first) ?? [], [preview]);
  const free = useMemo(() => preview?.tasks.filter((task) => task.locked || task.is_first) ?? [], [preview]);
  const keptCount = keepPaid ? optional.filter((task) => kept.has(task.id)).length : 0;
  const difference = preview ? Math.round(keptCount * preview.task_fee * 100) / 100 : 0;

  const toggle = (id: string, keep: boolean) =>
    setKept((current) => {
      const next = new Set(current);
      if (keep) next.add(id);
      else next.delete(id);
      return next;
    });

  const confirm = async () => {
    if (!preview || busy) return;
    setBusy(true);
    const drop = optional.filter((task) => !(keepPaid && kept.has(task.id))).map((task) => task.id);
    const result = await confirmRefundCancellation(drop, preview, difference, {
      keepPaid: keepPaid && keptCount > 0,
      reason,
      reasonNote: reasonNote.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      toast.error(paymentErrorText(result.code));
      return;
    }
    if (result.data.keep_charge === "failed") {
      toast.warning("ההחזר בוצע. החיוב על המטלות שבחרתם להשאיר לא עבר, ולכן הן הוסרו.");
    } else if (result.data.keep_charge === "unknown") {
      toast.info("ההחזר בוצע. מצב החיוב על המטלות לא ברור, והצוות יבדוק אותו.");
    } else {
      toast.success("המנוי בוטל והסכום יוחזר לכרטיס");
    }
    onOpenChange(false);
    onDone();
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <AlertDialogContent dir="rtl" className="max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>ביטול מנוי עם החזר מלא</AlertDialogTitle>
          <AlertDialogDescription>
            ההחזר אינו תלוי בשום חיוב. לפני האישור מוצג הפירוט המלא.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {loading || !preview ? (
          <p className="py-6 text-center text-sm text-muted-foreground">בודקים…</p>
        ) : (
          <div className="space-y-5 text-sm">
            <fieldset className="space-y-2">
              <legend className="font-bold">למה אתם מבטלים? (לא חובה)</legend>
              <p className="text-muted-foreground">התשובה לא משנה את סכום ההחזר ועוזרת לנו לטפל בבעיות.</p>
              {REASONS.map((item) => (
                <label key={item.value} className="flex cursor-pointer items-center gap-2">
                  <input type="radio" name="refund-reason" checked={reason === item.value} onChange={() => setReason(item.value)} />
                  {item.label}
                </label>
              ))}
              {reason && (
                <Textarea
                  aria-label="פירוט הסיבה"
                  placeholder="פירוט (לא חובה)"
                  maxLength={500}
                  rows={2}
                  value={reasonNote}
                  onChange={(e) => setReasonNote(e.target.value)}
                />
              )}
            </fieldset>

            {preview.tasks.length > 0 && (
              <div className="space-y-2">
                <p className="font-bold">מה יקרה למטלות שלכם</p>
                {free.length > 0 && (
                  <ul className="space-y-1">
                    {free.map((task) => (
                      <li key={task.id}>
                        <span className="font-bold">{task.name}</span>
                        <span className="text-muted-foreground"> · {task.is_first ? "המטלה הראשונה, נשארת ללא חיוב" : "מבצע כבר לקח אותה, נשארת ללא חיוב"}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {optional.length > 0 && (
                  <>
                    <p>{optional.length === 1 ? "מטלה פתוחה אחת תוסר" : `${optional.length} מטלות פתוחות יוסרו`}, אלא אם תבחרו להשאיר אותן בתשלום נפרד.</p>
                    <label className="flex cursor-pointer items-start gap-2 rounded-2xl border border-border p-3">
                      <Checkbox checked={keepPaid} onCheckedChange={(value) => setKeepPaid(value === true)} className="mt-0.5" />
                      <span>אני רוצה להשאיר מטלות פתוחות, בעמלת פרסום של {formatNis(preview.task_fee)} לכל מטלה. החיוב נפרד ומתבצע רק אחרי ההחזר.</span>
                    </label>
                    {keepPaid && (
                      <ul className="divide-y divide-border rounded-2xl border border-border">
                        {optional.map((task) => (
                          <li key={task.id} className="flex items-center justify-between gap-3 p-3">
                            <p className="min-w-0 truncate font-bold">{task.name}</p>
                            <label className="flex shrink-0 items-center gap-2 text-sm font-bold">
                              <Checkbox checked={kept.has(task.id)} onCheckedChange={(value) => toggle(task.id, value === true)} />
                              להשאיר
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="space-y-1 rounded-2xl bg-muted p-3">
              <p>החזר לכרטיס: <strong>{formatNis(Number(preview.refund_amount))}</strong></p>
              {difference > 0 ? (
                <>
                  <MerchantDetails service="task" />
                  <p>חיוב נפרד על {keptCount} מטלות שנשארות: <strong>{formatNis(difference)}</strong>, אחרי ההחזר</p>
                  <p className="text-muted-foreground">אם החיוב הנפרד לא יעבור, ההחזר נשאר והמטלות האלה יוסרו.</p>
                </>
              ) : (
                <p>אין חיוב נוסף.</p>
              )}
            </div>
          </div>
        )}

        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel disabled={busy}>חזרה</AlertDialogCancel>
          <Button onClick={confirm} disabled={busy || loading || !preview} className="rounded-2xl font-bold">
            {busy ? "מבטלים…" : difference > 0 ? `ביטול והחזר, ואז חיוב ${formatNis(difference)}` : "ביטול והחזר"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
