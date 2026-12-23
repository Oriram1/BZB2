import { MerchantDetails, PurchaseDocuments } from "@/components/billing/PurchaseDocuments";
import ChargeDisputeDialog from "@/components/billing/ChargeDisputeDialog";
import { useEffect, useState } from "react";
import { paymentErrorText } from "@/lib/paymentErrors";
import { formatDate, formatPrice } from "@/lib/format";
import { Link } from "react-router-dom";
import { AlertTriangle, CreditCard, Receipt, RefreshCw } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import CheckoutConsentDialog from "@/components/billing/CheckoutConsentDialog";
import PaymentSummaryDialog from "@/components/billing/PaymentSummaryDialog";
import { openPaymentTab, PAYMENT_POPUP_BLOCKED, PAYMENT_TAB_OPENED } from "@/lib/paymentTab";
import RefundCancelDialog from "@/components/billing/RefundCancelDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { graceEnd } from "@shared/billingPolicy.ts";
import { useAuth } from "@/contexts/AuthContext";
import { hasAccess, useSubscription } from "@/hooks/useSubscription";
import { supabase } from "@/integrations/supabase/client";
import {
  cancelSubscription,
  changePlan,
  previewRefundCancellation,
  previewProrataCancellation,
  confirmProrataCancellation,
  type ProrataQuote,
  isPaidPlan,
  usePlans,
  resumeSubscription,
  startCheckout,
  mergePaymentHistory,
  updateSubscriptionCard,
  type HistoryRow,
  type PlanId,
} from "@/lib/billing";
import { ROUTES } from "@/lib/routes";
import { toast } from "sonner";

const ORDER_STATUS: Record<HistoryRow["status"], string> = {
  pending: "בתהליך",
  paid: "שולם",
  failed: "נכשל",
  refunded: "זוכה",
};

const Subscription = () => {
  const { user } = useAuth();
  const { subscription, loading, failed, reload } = useSubscription();
  const [orders, setOrders] = useState<HistoryRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [replaceCardOpen, setReplaceCardOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [reviewOrder, setReviewOrder] = useState<HistoryRow | null>(null);
  const [disputeRow, setDisputeRow] = useState<HistoryRow | null>(null);
  const [receipt, setReceipt] = useState<{ id: string; requested_at: string } | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  async function requestReview() {
    if (!reviewOrder || reviewBusy) return;
    setReviewBusy(true);
    const { data, error } = await supabase.rpc("request_refund_review", { _order_id: reviewOrder.id.slice(6) });
    setReviewBusy(false);
    if (error || !data) toast.error("לא התקבל אישור לפנייה. אפשר לנסות שוב או לפנות לתמיכה.");
    else setReceipt(data);
  }
  const [refundOpen, setRefundOpen] = useState(false);
  const [cancelOptionsOpen, setCancelOptionsOpen] = useState(false);
  const [cancelChoice, setCancelChoice] = useState<"period_end" | "refund" | "now">("period_end");
  const [prorata, setProrata] = useState<ProrataQuote | null>(null);
  const [prorataOpen, setProrataOpen] = useState(false);
  const [canRefund, setCanRefund] = useState(false);
  const [refundChecking, setRefundChecking] = useState(false);
  const [refundCheckError, setRefundCheckError] = useState<string | null>(null);
  const [switchTo, setSwitchTo] = useState<PlanId | null>(null);

  const openCancellation = async () => {
    if (subscription?.status === "past_due") {
      setConfirmCancel(true);
      return;
    }
    setCancelChoice("period_end");
    setCanRefund(false);
    setProrata(null);
    setRefundCheckError(null);
    setRefundChecking(true);
    setCancelOptionsOpen(true);
    const [result, quote] = await Promise.all([
      subscription?.is_trial ? Promise.resolve({ ok: false as const, code: "no_active_subscription" }) : previewRefundCancellation(),
      previewProrataCancellation(),
    ]);
    setRefundChecking(false);
    // A full refund inside the cancellation window beats a pro-rata one.
    if (result.ok) setCanRefund(true);
    else if (quote.ok) setProrata(quote.data);
    else if (!["window_passed", "nothing_to_refund", "no_active_subscription"].includes(result.code)) {
      setRefundCheckError(paymentErrorText(quote.code === "refund_requires_review" ? quote.code : result.code));
    }
  };

  const endNow = async () => {
    if (!prorata || busy) return;
    setBusy(true);
    const result = await confirmProrataCancellation(prorata.refund_amount);
    setBusy(false);
    setProrataOpen(false);
    if (!result.ok) {
      toast.error(paymentErrorText(result.code));
      return;
    }
    if (result.data.refund_status === "succeeded") toast.success(`המנוי הסתיים. הוחזרו ${formatPrice(result.data.refund_amount)} ₪`);
    else if (result.data.refund_status === "review") toast.info("המנוי הסתיים. ההחזר לא הושלם אוטומטית והועבר לצוות לטיפול.");
    else toast.success("המנוי הסתיים");
    await reload();
  };

  useEffect(() => {
    if (!user) return;
    // Subscription payments and every other charge (task fees, plan changes).
    void Promise.all([
      supabase
        .from("payment_orders")
        .select("id, amount, status, kind, paid_at, created_at, document_url")
        .eq("user_id", user.id)
        .in("status", ["paid", "refunded"])
        .order("created_at", { ascending: false })
        .limit(24),
      supabase
        .from("billing_charges")
        .select("id, amount, status, purpose, paid_at, created_at, document_url")
        .eq("user_id", user.id)
        .in("status", ["paid", "refunded"])
        .gt("amount", 0)
        .order("created_at", { ascending: false })
        .limit(24),
    ]).then(([orderResult, chargeResult]) =>
      setOrders(
        mergePaymentHistory(
          (orderResult.data ?? []) as Parameters<typeof mergePaymentHistory>[0],
          (chargeResult.data ?? []) as Parameters<typeof mergePaymentHistory>[1],
        ),
      ),
    );
  }, [user, subscription?.current_period_end]);

  const { plans } = usePlans();
  const plan = subscription && isPaidPlan(subscription.plan_id) ? plans[subscription.plan_id] ?? null : null;
  const pendingPlan =
    subscription?.pending_plan_id && isPaidPlan(subscription.pending_plan_id)
      ? plans[subscription.pending_plan_id] ?? null
      : null;

  const refreshSubscription = async () => {
    const result = await reload();
    if (!result) return;
    if (result.failed) toast.error("לא הצלחנו לבדוק את מצב המנוי. אפשר לנסות שוב.");
    else if (hasAccess(result.subscription)) toast.success("המנוי שלך זמין בחשבון הזה");
    else toast.info("לא נמצא מנוי פעיל בחשבון הזה");
  };

  const cancel = async () => {
    setBusy(true);
    const result = await cancelSubscription();
    setBusy(false);
    setConfirmCancel(false);
    if (!result.ok) {
      toast.error(paymentErrorText(result.code));
      return;
    }
    toast.success("המנוי בוטל ולא יתחדש");
    await reload();
  };

  const resume = async () => {
    setBusy(true);
    const result = await resumeSubscription();
    setBusy(false);
    if (!result.ok) {
      toast.error(paymentErrorText(result.code));
      return;
    }
    toast.success("המנוי ימשיך להתחדש");
    await reload();
  };

  const switchPlan = async () => {
    if (!switchTo) return;
    setBusy(true);
    const result = await changePlan(switchTo);
    setBusy(false);
    setSwitchTo(null);
    if (!result.ok) {
      toast.error(paymentErrorText(result.code));
      return;
    }
    toast.success(
      result.data.status === "scheduled"
        ? "המעבר ייכנס לתוקף בסוף התקופה הנוכחית"
        : result.data.status === "schedule_cleared"
          ? "המעבר המתוכנן בוטל"
          : "המסלול עודכן",
    );
    await reload();
  };

  const replaceCard = async () => {
    const paymentTab = openPaymentTab();
    if (!paymentTab) { toast.error(PAYMENT_POPUP_BLOCKED); return; }
    setBusy(true);
    const result = await updateSubscriptionCard();
    if (!result.ok) {
      paymentTab.close();
      setBusy(false);
      toast.error(paymentErrorText(result.code));
      return;
    }
    const opened = paymentTab.navigate(result.data.url);
    setBusy(false);
    setReplaceCardOpen(false);
    setPayOpen(false);
    if (opened) toast.info(PAYMENT_TAB_OPENED);
    else toast.error("דף התשלום נסגר או לא זמין. אפשר לנסות שוב.");
  };

  const payOverdue = async () => {
    const paymentTab = openPaymentTab();
    if (!paymentTab) { toast.error(PAYMENT_POPUP_BLOCKED); return; }
    setBusy(true);
    const result = await startCheckout(null);
    if (!result.ok) {
      paymentTab.close();
      setBusy(false);
      toast.error(paymentErrorText(result.code));
      return;
    }
    const opened = paymentTab.navigate(result.data.url);
    setBusy(false);
    setReplaceCardOpen(false);
    setPayOpen(false);
    if (opened) toast.info(PAYMENT_TAB_OPENED);
    else toast.error("דף התשלום נסגר או לא זמין. אפשר לנסות שוב.");
  };

  return (
    <div className="figma relative min-h-screen overflow-x-clip bg-background" dir="rtl">
      <div className="figma-honeycomb pointer-events-none fixed inset-x-0 bottom-0 h-[min(542px,65vh)]" aria-hidden="true" />
      <PageHeader variant="figma" centerTitle title="המנוי שלי" titleIsPageHeading icon={<CreditCard size={18} />} />

      <div className="relative z-10 max-w-2xl mx-auto px-4 py-6 space-y-5">
        {loading ? (
          <Skeleton className="h-48 w-full rounded-2xl" aria-busy="true" />
        ) : failed ? (
          <Card className="border-border">
            <CardContent className="p-6 text-sm text-muted-foreground">
              לא הצלחנו לטעון את פרטי המנוי. אפשר לנסות שוב בכפתור רענון מצב המנוי.
            </CardContent>
          </Card>
        ) : !subscription ? (
          <Card className="border-border">
            <CardHeader>
              <CardTitle className="text-lg">אין מנוי פעיל</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p>החשבון שלך במסלול החינמי. מנוי מבטל את העמלה על משימות.</p>
              <Button asChild className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">
                <Link to={ROUTES.pricing}>למסלולים</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg flex items-center justify-between gap-2">
                <span>מנוי {plan?.name ?? subscription.plan_id}</span>
                {subscription.status === "active" && !subscription.cancel_at_period_end && <Badge>פעיל</Badge>}
                {subscription.status === "active" && subscription.cancel_at_period_end && (
                  <Badge variant="secondary">לא יתחדש</Badge>
                )}
                {subscription.status === "past_due" && <Badge variant="destructive">החיוב נכשל</Badge>}
                {subscription.status === "canceled" && <Badge variant="secondary">בוטל</Badge>}
                {subscription.status === "expired" && <Badge variant="secondary">הסתיים</Badge>}
              </CardTitle>
            </CardHeader>

            <CardContent className="space-y-4 text-sm">
              {subscription.status === "active" && subscription.is_trial && (
                <p className="rounded-2xl bg-primary/10 p-3 font-bold text-primary-ink">
                  החודש החינם שלך פעיל עד {formatDate(subscription.current_period_end)}.
                  {subscription.cancel_at_period_end
                    ? " המנוי לא יתחדש ולא יהיה חיוב בסיום החודש החינם."
                    : plan ? ` אחריו הכרטיס יחויב ב-${formatPrice(plan.price)} ₪, ואפשר לבטל עד אז.` : ""}
                </p>
              )}

              {subscription.status === "active" && (
                <p className="text-muted-foreground">
                  {subscription.cancel_at_period_end
                    ? `המנוי פעיל עד ${formatDate(subscription.current_period_end)} ולא יתחדש.`
                    : pendingPlan
                      ? `ב-${formatDate(subscription.current_period_end)} יתבצע מעבר למסלול ${pendingPlan.name} וחיוב של ${formatPrice(pendingPlan.price)} ₪.`
                      : `המנוי מתחדש ב-${formatDate(subscription.current_period_end)}${plan ? ` בסך ${formatPrice(plan.price)} ₪` : ""}.`}
                </p>
              )}

              {subscription.status === "past_due" && (
                <div className="rounded-2xl bg-destructive/10 border border-destructive/30 p-4 space-y-2">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle size={16} />
                    לא הצלחנו לחייב את הכרטיס
                  </p>
                  <p className="text-muted-foreground">
                    המנוי ממשיך לפעול עד {formatDate(graceEnd(subscription.current_period_end))}.
                    {subscription.next_attempt_at &&
                      ` ננסה שוב ב-${formatDate(subscription.next_attempt_at)}, או שאפשר לשלם עכשיו בכרטיס אחר.`}
                  </p>
                  <Button
                    onClick={() => setPayOpen(true)}
                    disabled={busy}
                    className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold"
                  >
                    לתשלום ועדכון כרטיס
                  </Button>
                </div>
              )}

              {(subscription.status === "canceled" || subscription.status === "expired") && (
                <div className="space-y-3 text-muted-foreground">
                  <p>המנוי הסתיים. החשבון נשאר פעיל במסלול החינמי.</p>
                  <Button asChild className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">
                    <Link to={ROUTES.pricing}>לחידוש המנוי</Link>
                  </Button>
                </div>
              )}

              {subscription.card_last4 && (subscription.status === "active" || subscription.status === "past_due") && (
                <p className="text-muted-foreground flex items-center gap-1.5">
                  <CreditCard size={15} />
                  כרטיס שמסתיים ב-{subscription.card_last4}
                </p>
              )}

              {(subscription.status === "active" || subscription.status === "past_due") && (
                <div className="space-y-2">
                  <Button variant="outline" onClick={() => setReplaceCardOpen(true)} disabled={busy} className="rounded-2xl font-bold">
                    <CreditCard size={16} className="ms-1" />
                    החלפת כרטיס אשראי
                  </Button>
                  <p className="text-xs text-muted-foreground">מעבר לדף מאובטח לשמירת כרטיס חדש, ללא חיוב כעת. מצב המנוי ומועד החידוש לא ישתנו.</p>
                </div>
              )}

              {subscription.status === "active" && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {subscription.cancel_at_period_end ? (
                    <Button onClick={resume} disabled={busy} className="rounded-2xl font-bold">
                      חזרה למנוי מתחדש
                    </Button>
                  ) : (
                    <>
                      <Button variant="outline" onClick={() => void openCancellation()} disabled={busy} className="rounded-2xl font-bold">
                        ביטול מנוי
                      </Button>
                    </>
                  )}
                  {!subscription.cancel_at_period_end && isPaidPlan(subscription.plan_id) && (
                    <Button
                      variant="ghost"
                      onClick={() => setSwitchTo(subscription.plan_id === "annual" ? "quarterly" : "annual")}
                      disabled={busy}
                      className="rounded-2xl font-bold"
                    >
                      {subscription.plan_id === "annual" ? "מעבר למסלול רבעוני" : "מעבר למסלול שנתי"}
                    </Button>
                  )}
                </div>
              )}

              {subscription.status === "past_due" && (
                <Button variant="ghost" onClick={() => setConfirmCancel(true)} disabled={busy} className="rounded-2xl text-muted-foreground">
                  ביטול המנוי
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        <Card className="border-border">
          <CardContent className="p-5 space-y-3 text-sm">
            <p className="font-bold">כבר רכשת מנוי?</p>
            <p className="text-muted-foreground">
              המנוי משויך לחשבון שלך וזמין גם במכשיר חדש. צריך להתחבר לחשבון שבו בוצעה הרכישה.
            </p>
            <Button variant="outline" onClick={() => void refreshSubscription()} disabled={loading || busy}
              aria-busy={loading} className="min-h-11 rounded-2xl font-bold">
              <RefreshCw size={16} aria-hidden="true" className={`ms-1 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`} />
              {loading ? "בודקים את מצב המנוי…" : "רענון מצב המנוי"}
            </Button>
            <p className="text-xs text-muted-foreground">הרענון בודק את המנוי הקיים. לא מתבצע חיוב נוסף.</p>
          </CardContent>
        </Card>

        {user && <PurchaseDocuments userId={user.id} />}
        {orders.length > 0 && (
          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg flex items-center gap-2">
                <Receipt size={18} className="text-primary-ink" />
                היסטוריית תשלומים
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border text-sm">
                {orders.map((order) => (
                  <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <span>
                      {formatDate(order.date)} · {order.label} · {Number(order.amount).toLocaleString("he-IL", { minimumFractionDigits: Number.isInteger(order.amount) ? 0 : 2 })} ₪
                    </span>
                    <span className="flex items-center gap-3 text-muted-foreground">
                      {ORDER_STATUS[order.status]}
                      {order.document_url?.startsWith("https://") && (
                        <a href={order.document_url} target="_blank" rel="noopener noreferrer" className="underline text-primary-ink">
                          חשבונית
                        </a>
                      )}
                    </span>
                    {order.status === "paid" && order.id.startsWith("order-") && (
                      <Button variant="outline" size="sm" onClick={() => { setReviewOrder(order); setReceipt(null); }}>
                        בקשת בדיקת החזר
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => setDisputeRow(order)}>
                      יש בעיה בחיוב הזה
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>

      <ChargeDisputeDialog row={disputeRow} onClose={() => setDisputeRow(null)} />

      <AlertDialog open={!!reviewOrder} onOpenChange={open => { if (!open && !reviewBusy) setReviewOrder(null); }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>{receipt ? "הפנייה נקלטה" : "בקשת בדיקת החזר"}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {receipt ? <>מספר הפנייה {receipt.id} · {formatDate(receipt.requested_at)}</> :
                <>הצוות יבדוק את הזכאות להחזר עבור {reviewOrder?.label} מיום {reviewOrder && formatDate(reviewOrder.date)} בסך {reviewOrder?.amount} ₪. מועד הפנייה יישמר. הבקשה אינה מפסיקה את חידוש המנוי ואינה מבצעת זיכוי אוטומטי.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reviewBusy}>{receipt ? "סגירה" : "חזרה"}</AlertDialogCancel>
            {!receipt && <Button disabled={reviewBusy} onClick={requestReview}>שליחת בקשה לצוות</Button>}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={cancelOptionsOpen} onOpenChange={setCancelOptionsOpen}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>איך לבטל את המנוי?</AlertDialogTitle>
            <AlertDialogDescription>יש לבחור מתי המנוי יסתיים. שום שינוי לא יבוצע לפני האישור הבא.</AlertDialogDescription>
          </AlertDialogHeader>
          <div role="radiogroup" aria-label="מועד ביטול המנוי" className="space-y-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border p-3 text-sm">
              <input type="radio" name="cancel-choice" checked={cancelChoice === "period_end"} onChange={() => setCancelChoice("period_end")} className="mt-1" />
              <span><strong className="block">בסוף התקופה</strong>המנוי יישאר פעיל עד {formatDate(subscription?.current_period_end)} ולא יתחדש. אין החזר.</span>
            </label>
            {prorata && (
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border p-3 text-sm">
                <input type="radio" name="cancel-choice" checked={cancelChoice === "now"} onChange={() => setCancelChoice("now")} className="mt-1" />
                <span><strong className="block">עכשיו, עם החזר יחסי</strong>{prorata.trial
                  ? "חודש החינם יסתיים היום. לא יתבצע חיוב."
                  : `המנוי יסתיים היום. יוחזר ${formatPrice(prorata.refund_amount)} ₪ על ${prorata.unused_days} ימים שלא נוצלו.`}</span>
              </label>
            )}
            {canRefund && (
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border p-3 text-sm">
                <input type="radio" name="cancel-choice" checked={cancelChoice === "refund"} onChange={() => setCancelChoice("refund")} className="mt-1" />
                <span><strong className="block">עכשיו, עם החזר</strong>המנוי יסתיים מיד. במסך הבא יוצגו סכום ההחזר והמטלות לבחירה.</span>
              </label>
            )}
            <p className="text-sm text-muted-foreground">לבדיקה פרטנית של עסקה אפשר לבחור ״בקשת בדיקת החזר״ בהיסטוריית התשלומים. אפשר גם לשלוח <Link to={ROUTES.cancelTransaction} className="text-primary hover:underline">הודעת ביטול</Link>.</p>
            {refundChecking && <p className="text-sm text-muted-foreground">בודקים זכאות להחזר…</p>}
            {refundCheckError && <p role="alert" className="text-sm text-destructive">{refundCheckError} ביטול בסוף התקופה עדיין זמין.</p>}
          </div>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel>חזרה</AlertDialogCancel>
            <Button disabled={refundChecking} onClick={() => {
              setCancelOptionsOpen(false);
              if (cancelChoice === "refund") setRefundOpen(true);
              else if (cancelChoice === "now") setProrataOpen(true);
              else setConfirmCancel(true);
            }}>המשך</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={prorataOpen} onOpenChange={(open) => { if (!busy) setProrataOpen(open); }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>לסיים את המנוי היום?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>המנוי יסתיים היום, {prorata && formatDate(prorata.ends_at)}, במקום ב-{prorata && formatDate(prorata.period_end)}. אי אפשר לחזור בזה.</p>
                {prorata && !prorata.trial && (
                  <ul className="list-disc ps-5 space-y-1">
                    <li>שולם על התקופה: {formatPrice(prorata.paid_amount ?? 0)} ₪ ({prorata.period_days} ימים)</li>
                    <li>ימים שלא נוצלו: {prorata.unused_days} (היום נחשב כיום שנוצל)</li>
                    <li><strong>החזר: {formatPrice(prorata.refund_amount)} ₪</strong> לכרטיס שחויב, בדרך כלל בתוך כמה ימי עסקים</li>
                  </ul>
                )}
                {prorata?.trial && <p>זה חודש חינם, אז אין חיוב ואין החזר.</p>}
                <p>המטלות שכבר פורסמו נשארות. החשבון עובר למסלול החינמי, ופרסום מטלה נוספת יהיה כרוך בעמלת פרסום.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel disabled={busy}>חזרה</AlertDialogCancel>
            <Button onClick={endNow} disabled={busy}>{busy ? "מסיימים…" : "כן, לסיים היום"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>לבטל את המנוי?</AlertDialogTitle>
            <AlertDialogDescription>
              {subscription?.status === "past_due"
                ? "המנוי יסתיים מיד ולא ננסה לחייב שוב."
                : `לא יבוצע חיוב נוסף. המנוי יישאר פעיל עד ${formatDate(subscription?.current_period_end)}, ואפשר לחזור בו עד אז. בבחירה זו אין החזר על יתרת התקופה.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel disabled={busy}>חזרה</AlertDialogCancel>
            <AlertDialogAction onClick={cancel} disabled={busy}>
              כן, לבטל
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RefundCancelDialog
        open={refundOpen}
        onOpenChange={setRefundOpen}
        onDone={() => {
          void reload();
        }}
      />

      <AlertDialog open={switchTo !== null} onOpenChange={(open) => !open && setSwitchTo(null)}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>מעבר למסלול {switchTo ? plans[switchTo]?.name : ""}</AlertDialogTitle>
            <AlertDialogDescription>
              {switchTo === "annual" && !subscription?.is_trial
                ? "המעבר מיידי. הזמן שנשאר במסלול הנוכחי יקוזז ממחיר המסלול השנתי, ויחויב רק ההפרש."
                : switchTo === "annual"
                  ? "המסלול ישתנה עכשיו. עדיין לא בוצע חיוב, והכרטיס יחויב בסוף החודש החינם."
                  : `המעבר ייכנס לתוקף בסוף התקופה הנוכחית (${formatDate(subscription?.current_period_end)}). לא יהיה חיוב או החזר עכשיו.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <MerchantDetails service="plan" />
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel disabled={busy}>חזרה</AlertDialogCancel>
            <AlertDialogAction onClick={switchPlan} disabled={busy}>
              אישור
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PaymentSummaryDialog open={replaceCardOpen} title="החלפת כרטיס אשראי" amount={0}
        description="שמירת כרטיס חדש לחיובים עתידיים. מצב המנוי ומועד החידוש לא ישתנו."
        savesCard busy={busy} onOpenChange={setReplaceCardOpen} onConfirm={replaceCard} />

      <CheckoutConsentDialog
        open={payOpen}
        overdue
        plan={subscription && isPaidPlan(subscription.plan_id) ? subscription.plan_id : null}
        busy={busy}
        onOpenChange={setPayOpen}
        onConfirm={payOverdue}
      />
    </div>
  );
};

export default Subscription;
