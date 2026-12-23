import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import { Button } from "@/components/ui/button";
import { confirmCharge, confirmOrder, paymentFailureMessage, type Confirmation } from "@/lib/billing";
import { NETWORK_ERROR } from "@/lib/invokeFunction";
import { CREATE_TASK_RESUME_PATH, ROUTES } from "@/lib/routes";
import { readStorage } from "@/lib/storage";
import { TASK_DRAFT_KEY } from "@/lib/taskBilling";

type Outcome = "checking" | "paid" | "failed" | "cancelled" | "unknown";
type ChargeNote = "task" | "task-review" | "card" | "trial" | "trial-used" | "card-update";

const chargeNoteFor = (charge: Confirmation): ChargeNote => {
  if (charge.cardUpdated) return "card-update";
  if (charge.trial) return "trial";
  if (charge.trialRefused) return "trial-used";
  if (charge.taskId) return charge.awaitingReview ? "task-review" : "task";
  return "card";
};

const POLL_MS = 2_000;
const MAX_POLLS = 8;

/**
 * Where Cardcom sends the customer after the card page.
 *
 * The `result` in the address is only a hint about which button they pressed —
 * anyone can type it. The truth comes from the server, which asks Cardcom, so
 * a page reading "success" without a paid order never shows a success.
 */
const BillingReturn = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const orderId = params.get("order");
  const chargeId = params.get("charge");
  const hint = params.get("result");
  const cardUpdateFlow = params.get("flow") === "card-update";
  const [failureReason, setFailureReason] = useState<string | undefined>();
  const [outcome, setOutcome] = useState<Outcome>("checking");

  const [chargeNote, setChargeNote] = useState<ChargeNote | null>(null);

  useEffect(() => {
    if (!orderId && !chargeId) {
      navigate(ROUTES.subscription, { replace: true });
      return;
    }

    let cancelled = false;
    // A cancel or failure redirect rarely needs long: the webhook may still be
    // in flight for a success, so only that case is worth waiting on.
    const polls = hint === "success" ? MAX_POLLS : 2;

    const run = async () => {
      for (let attempt = 0; attempt < polls; attempt += 1) {
        const confirmed = chargeId ? await confirmCharge(chargeId) : await confirmOrder(orderId!);
        if (cancelled) return;
        if (confirmed.ok && confirmed.data.status === "paid") {
          if (chargeId) {
            const note = chargeNoteFor(confirmed.data);
            setChargeNote(note);
            // A task form was waiting for this card: put the person back on it.
            if (note === "card" && readStorage(TASK_DRAFT_KEY, "session")) {
              navigate(CREATE_TASK_RESUME_PATH, { replace: true });
              return;
            }
          }
          return setOutcome("paid");
        }
        if (confirmed.ok && confirmed.data.status === "failed") {
          setFailureReason(confirmed.data.failureReason);
          return setOutcome("failed");
        }
        // Only a lost connection is worth another try; any answer from the server is final.
        if (!confirmed.ok && confirmed.code !== NETWORK_ERROR) return setOutcome("unknown");
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
      if (!cancelled) setOutcome(hint === "cancel" ? "cancelled" : hint === "failed" ? "failed" : "unknown");
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [orderId, chargeId, hint, navigate]);

  return (
    <AuthLayout
      headerTitle={cardUpdateFlow ? "החלפת כרטיס" : "תשלום"}
      width="max-w-md"
      onBack={outcome === "paid" && (chargeNote === "task" || chargeNote === "task-review") ? () => navigate(`${ROUTES.myTasks}?tab=published`, { replace: true }) : undefined}
    >
      <section className="my-auto rounded-[20px] border border-[#E5E1DB] bg-card px-6 py-10 text-center space-y-5 shadow-[0_8px_24px_rgba(37,30,24,0.06)]">
        {outcome === "checking" && (
          <>
            <Loader2 className="mx-auto animate-spin text-primary" size={40} aria-hidden />
            <h1 className="text-2xl font-extrabold text-[#251E18]">{cardUpdateFlow ? "מאמתים את הכרטיס…" : "מאמתים את התשלום…"}</h1>
            <p className="text-muted-foreground">זה לוקח כמה שניות. אין לסגור את הדף.</p>
          </>
        )}

        {outcome === "paid" && (
          <>
            <CheckCircle2 className="mx-auto text-primary" size={48} aria-hidden />
            <h1 className="text-2xl font-extrabold text-[#251E18]">
              {chargeNote === "card-update" ? "הכרטיס הוחלף בהצלחה" : chargeNote === "card" ? "הכרטיס נשמר" : chargeNote === "trial" ? "החודש החינם התחיל 🎁" : chargeNote === "trial-used" ? "החודש החינם כבר נוצל" : "התשלום התקבל, תודה!"}
            </h1>
            <p className="text-muted-foreground">
              {chargeNote === "card-update"
                ? "לא בוצע חיוב. הכרטיס החדש נשמר לחיובים עתידיים. נשלח אישור במייל. מצב המנוי ומועד החידוש לא השתנו."
                : chargeNote === "task"
                ? "המטלה שולמה ועולה לאפליקציה."
                : chargeNote === "task-review"
                ? "התשלום התקבל לפני אישור המטלה. אם המטלה תידחה, נפתח בקשה להחזר מלא."
                : chargeNote === "trial-used"
                  ? "הכרטיס נשמר ולא בוצע חיוב. החודש החינם ניתן פעם אחת לאדם, ולכן אפשר להצטרף למנוי בתשלום מדף המנוי."
                : chargeNote === "card"
                  ? "לא בוצע חיוב. הכרטיס ישמש רק אחרי שנאשר מטלה בתשלום."
                  : chargeNote === "trial"
                    ? "הכרטיס יחויב רק בסוף החודש, ואפשר לבטל עד אז."
                    : "המנוי פעיל. שלחנו אישור במייל."}
            </p>
            <Button asChild className="w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">
              <Link to={chargeNote === "task" || chargeNote === "task-review" ? `${ROUTES.myTasks}?tab=published` : ROUTES.subscription}>
                {chargeNote === "task" || chargeNote === "task-review" ? "למטלות שלי" : "למנוי שלי"}
              </Link>
            </Button>
          </>
        )}

        {(outcome === "failed" || outcome === "cancelled") && (
          <>
            <CircleAlert className="mx-auto text-destructive" size={48} aria-hidden />
            <h1 className="text-2xl font-extrabold text-[#251E18]">
              {cardUpdateFlow ? "החלפת הכרטיס לא הושלמה" : outcome === "cancelled" ? "התשלום בוטל" : "התשלום לא הושלם"}
            </h1>
            <p className="text-muted-foreground">{outcome === "cancelled" ? "הפעולה בוטלה. אפשר לחזור ולנסות שוב." : paymentFailureMessage(failureReason)}</p>
            <Button asChild className="w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">
              <Link to={cardUpdateFlow ? ROUTES.subscription : ROUTES.pricing}>{cardUpdateFlow ? "חזרה למנוי שלי" : "חזרה למסלולים"}</Link>
            </Button>
          </>
        )}

        {outcome === "unknown" && (
          <>
            <CircleAlert className="mx-auto text-muted-foreground" size={48} aria-hidden />
            <h1 className="text-2xl font-extrabold text-[#251E18]">עדיין לא קיבלנו אישור</h1>
            <p className="text-muted-foreground">
              {cardUpdateFlow
                ? "עדיין אין אישור להחלפת הכרטיס. אפשר לבדוק את פרטי הכרטיס במסך המנוי."
                : "אם בוצע חיוב, המנוי יופיע תוך דקות ספורות ותגיע הודעה. אפשר לבדוק את מצב המנוי בדף שלו."}
            </p>
            <Button asChild className="w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">
              <Link to={ROUTES.subscription}>למנוי שלי</Link>
            </Button>
          </>
        )}
      </section>
    </AuthLayout>
  );
};

export default BillingReturn;
