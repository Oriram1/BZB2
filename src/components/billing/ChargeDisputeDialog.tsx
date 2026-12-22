import { useEffect, useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { paymentErrorText } from "@/lib/paymentErrors";
import { openChargeDispute, type HistoryRow } from "@/lib/billing";
import { toast } from "sonner";

type Receipt = { reference: string; inquiry_due: string; answer_due: string; email_sent: boolean };

/**
 * "There is a problem with this charge": opens a dispute that staff must look
 * into within 10 business days and answer in writing within 21.
 */
export default function ChargeDisputeDialog({ row, onClose }: { row: HistoryRow | null; onClose: () => void }) {
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useEffect(() => {
    if (row) { setDetails(""); setReceipt(null); }
  }, [row]);

  const submit = async () => {
    if (!row || busy) return;
    setBusy(true);
    const result = await openChargeDispute(row, details.trim());
    setBusy(false);
    if (!result.ok) {
      toast.error(paymentErrorText(result.code));
      return;
    }
    setReceipt(result.data);
  };

  return (
    <AlertDialog open={!!row} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <AlertDialogContent dir="rtl">
        <AlertDialogHeader>
          <AlertDialogTitle>{receipt ? "הפנייה נקלטה" : "יש בעיה בחיוב הזה"}</AlertDialogTitle>
          <AlertDialogDescription>
            {receipt
              ? <>מספר הפנייה: <strong>{receipt.reference}</strong>. נברר את החיוב עד {formatDate(receipt.inquiry_due)}, ותשובה בכתב תישלח אליך עד {formatDate(receipt.answer_due)}. אם יתברר שחויבת ביותר מדי, נחזיר את ההפרש.{receipt.email_sent ? " אישור נשלח למייל." : ""}</>
              : <>{row?.label} מיום {row && formatDate(row.date)} בסך {row?.amount} ₪. יש לפרט מה לא תקין בחיוב. נברר תוך 10 ימי עסקים ונשיב בכתב תוך 21 ימי עסקים.</>}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {!receipt && (
          <Textarea
            aria-label="מה לא תקין בחיוב"
            placeholder="לדוגמה: חויבתי פעמיים, או בסכום אחר מהמוצג"
            rows={3}
            maxLength={1000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        )}
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel disabled={busy}>{receipt ? "סגירה" : "חזרה"}</AlertDialogCancel>
          {!receipt && (
            <Button disabled={busy || details.trim().length < 5} onClick={submit} className="rounded-2xl font-bold">
              {busy ? "שולחים…" : "שליחת פנייה"}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
