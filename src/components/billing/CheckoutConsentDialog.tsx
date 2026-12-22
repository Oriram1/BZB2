import { MerchantDetails } from "@/components/billing/PurchaseDocuments";
import { useEffect, useState } from "react";
import { formatPrice } from "@/lib/format";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { periodShort, usePlans, type PlanId } from "@/lib/billing";

interface Props {
  open: boolean;
  plan: PlanId | null;
  busy: boolean;
  /** Paying an overdue renewal rather than buying a new plan. */
  overdue?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** When set, the first month is free: the card is saved now and charged at its end. */
  onStartTrial?: () => void;
}

/**
 * The step before any card page opens. Renewal is automatic, so the customer
 * has to see the price, the cadence and how to stop it, and tick a box, before
 * they are sent to pay. The server refuses to create a payment without this.
 */
const CheckoutConsentDialog = ({ open, plan, busy, overdue = false, onOpenChange, onConfirm, onStartTrial }: Props) => {
  const [agreed, setAgreed] = useState(false);
  const { plans } = usePlans();
  const info = plan ? plans[plan] ?? null : null;

  useEffect(() => {
    if (!open) setAgreed(false);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl" dir="rtl">
        <DialogHeader>
          <DialogTitle className="text-center text-2xl font-extrabold">
            {overdue ? "תשלום עבור החידוש" : `מנוי ${info?.name ?? ""}`}
          </DialogTitle>
          <DialogDescription className="text-center text-base pt-1">
            {info ? `${formatPrice(info.price)} ₪ ${periodShort(info.periodMonths)}` : ""}
          </DialogDescription>
        </DialogHeader>
          <MerchantDetails service="plan" />

        <div className="rounded-2xl bg-muted p-4 text-sm space-y-2">
          <p className="font-bold">סה״כ עכשיו: {onStartTrial ? "0" : info ? formatPrice(info.price) : "טרם נטען"} ₪</p>
          {onStartTrial && info && <p>לאחר החודש החינם: {formatPrice(info.price)} ₪ {periodShort(info.periodMonths)}.</p>}
          <p>הכרטיס יישמר אצל חברת הסליקה לחידוש המנוי. Apple Pay, Google Pay ו-Bit אינם זמינים לשמירת כרטיס למנוי.</p>
          <p>דף התשלום ייפתח בכרטיסייה נפרדת. המסך הזה יישאר פתוח.</p>
        </div>

        <ul className="text-sm text-muted-foreground space-y-1.5 list-disc pr-5">
          {onStartTrial && (
            <li>החודש הראשון חינם, פעם אחת בלבד. הכרטיס נשמר עכשיו ויחויב רק בסוף החודש.</li>
          )}
          <li>המנוי מתחדש אוטומטית בסוף כל תקופה, בכרטיס שתזינו עכשיו, עד שתבטלו.</li>
          <li>לפני כל חיוב נשלחת תזכורת במייל ובהודעה. במנוי שנתי נשלחת גם תזכורת מוקדמת, כחודש וחצי לפני החידוש. אם תזכורת לא נשלחה בזמן, המנוי לא יתחדש ולא תחויבו.</li>
          <li>אפשר לבטל בכל עת מתוך האפליקציה, בשתי דרכים: הפסקת החידוש, והמנוי נשאר פעיל עד סוף התקופה ששולמה; או סיום מיידי עם החזר יחסי על הימים המלאים שלא נוצלו.</li>
          <li>כל רכישה נבדקת בנפרד. בשירות מתמשך שנרכש במכר מרחוק וחלה עליו זכות הביטול הרגילה, ניתן לבטל בתוך 14 יום מהעסקה או מקבלת מסמך פרטי העסקה, לפי המאוחר. ייתכנו זכויות נוספות לפי דין.</li>
          <li>פרטי הכרטיס המלאים מוזנים ונשמרים אצל חברת הסליקה. אצלנו נשמרים רק מזהה מאובטח לחיוב ופרטי תצוגה.</li>
        </ul>

        <div className="flex items-start gap-3 rounded-2xl border border-border p-3">
          <Checkbox
            id="renewal-consent"
            checked={agreed}
            onCheckedChange={(value) => setAgreed(value === true)}
            className="mt-1"
          />
          <label htmlFor="renewal-consent" className="text-sm font-medium cursor-pointer">
            קראתי ואני מאשר/ת חידוש אוטומטי, ואת{" "}
            <Link to="/terms" className="underline text-primary-ink" target="_blank">
              התקנון
            </Link>
            .
          </label>
        </div>

        <DialogFooter className="flex flex-col sm:flex-col gap-2">
          {onStartTrial && (
            <Button
              onClick={onStartTrial}
              disabled={!agreed || busy || !info}
              className="w-full py-6 text-base font-extrabold gradient-honey text-primary-foreground rounded-2xl border-none"
            >
              {busy ? <Loader2 className="animate-spin" size={18} /> : "להתחלת חודש חינם 🎁"}
            </Button>
          )}
          {/* While the free month is on offer, paying up front gives the customer
              nothing extra, so the only way forward is the free month. Once it
              is used (or never offered) this is the one button. */}
          {!onStartTrial && (
            <Button
              onClick={onConfirm}
              disabled={!agreed || busy || !info}
              className="w-full py-6 text-base font-extrabold gradient-honey text-primary-foreground rounded-2xl border-none"
            >
              {busy ? <Loader2 className="animate-spin" size={18} /> : "המשך לתשלום"}
            </Button>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy} className="w-full rounded-2xl">
            ביטול
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CheckoutConsentDialog;
