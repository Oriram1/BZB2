import { openPaymentTab, PAYMENT_POPUP_BLOCKED, PAYMENT_TAB_OPENED } from "@/lib/paymentTab";
import { paymentErrorText } from "@/lib/paymentErrors";
import { formatPrice } from "@/lib/format";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchPublishQuote, type PublishQuote } from "@/lib/taskBilling";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import PageHeader from "@/components/PageHeader";
import CheckoutConsentDialog from "@/components/billing/CheckoutConsentDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { hasAccess, useSubscription } from "@/hooks/useSubscription";
import { isPaidPlan, periodShort, startCheckout, startTrial, usePlans, type PlanId } from "@/lib/billing";
import { supabase } from "@/integrations/supabase/client";
import { feeText, useTaskFees } from "@/lib/taskFees";
import { ROUTES } from "@/lib/routes";
import { toast } from "sonner";
import { hasPreviousAppScreen } from "@/lib/appHistory";

const basePlans = [
  {
    id: "free", name: "חינם", price: "0 ₪", period: "", description: "המטלה הראשונה חינם, ואחריה {fee} למשימה",
    features: ["הרשמה חינם, בלי כרטיס אשראי", "המטלה הראשונה שלכם חינם", "{fee} על כל משימה נוספת", "גישה לכל המטלות"], popular: false,
  },
  {
    id: "quarterly", name: "רבעוני", price: "", period: "", description: "ללא עמלה על משימות",
    features: ["ללא עמלות", "גישה לכל המטלות", "תמיכה בדוא״ל", "עדיפות בתוצאות"], popular: true,
  },
  {
    id: "annual", name: "שנתי", price: "", period: "", description: "החיסכון הגדול ביותר",
    features: ["ללא עמלות", "גישה לכל המטלות", "תמיכה מועדפת", "עדיפות בתוצאות", "סטטיסטיקות מתקדמות"], popular: false,
  },
];

const Pricing = () => {
  const { user, roles, loading: authLoading } = useAuth();
  const { subscription, loading: subscriptionLoading } = useSubscription();
  const [params, setParams] = useSearchParams();
  const [checkoutPlan, setCheckoutPlan] = useState<PlanId | null>(null);
  const [busy, setBusy] = useState(false);
  const { plans: livePlans, loading: plansLoading } = usePlans();

  // Prices and cadence come from the plans table, so changing a price in the
  // admin screen is the only edit. A paid plan whose price has not loaded shows
  // a placeholder rather than a number that might be stale.
  const fees = useTaskFees();
  const taskFee = feeText(fees?.task_fee);
  const plans = basePlans.map((plan) => {
    if (!isPaidPlan(plan.id)) {
      return {
        ...plan,
        description: plan.description.replace("{fee}", taskFee),
        features: plan.features.map((feature) => feature.replace("{fee}", taskFee)),
      };
    }
    const live = livePlans[plan.id];
    if (!live) return { ...plan, price: plansLoading ? "…" : "—", period: "" };
    return {
      ...plan,
      name: live.name,
      price: `${formatPrice(live.price)} ₪`,
      period: periodShort(live.periodMonths),
    };
  });

  // The free month is once per user; the server decides, this only hides the offer.
  const [trialAvailable, setTrialAvailable] = useState(false);
  useEffect(() => {
    if (!user) {
      setTrialAvailable(false);
      return;
    }
    let active = true;
    void supabase
      .from("billing_user_state")
      .select("free_month_used_at")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (active) setTrialAvailable(!error && !data?.free_month_used_at);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const { data: publishQuote, error: quoteError, isFetching: quoteFetching } = useQuery({
    queryKey: ["pricing-publish-quote", user?.id],
    enabled: !authLoading && !!user && roles.includes("tasker"),
    queryFn: async () => {
      const quote = await fetchPublishQuote(false);
      if (!quote) throw new Error("missing_publish_quote");
      return quote;
    },
  });
  const freeTaskAvailable = !authLoading && !!user && roles.includes("tasker") && !quoteFetching && !quoteError && publishQuote?.free_slot === true;

  const navigate = useNavigate();
  const goBack = () => { if (hasPreviousAppScreen()) { navigate(-1); } else { navigate(ROUTES.tasks, { replace: true }); } };

  const isTasker = roles.includes("tasker");
  const subscribed = hasAccess(subscription);
  const trialEligible = !subscriptionLoading && trialAvailable && !subscription?.first_paid_at && !subscribed;

  // Registering for a paid plan lands here with ?plan=…&checkout=1 so the
  // consent step is the same one a signed-in visitor sees. Wait for roles and
  // the existing subscription to load: a subscriber must not be offered a
  // second purchase.
  useEffect(() => {
    const planParam = params.get("plan");
    if (params.get("checkout") !== "1" || !isPaidPlan(planParam)) return;
    if (authLoading || subscriptionLoading || !user || roles.length === 0) return;
    if (isTasker && !subscribed) setCheckoutPlan(planParam);
    setParams({}, { replace: true });
  }, [params, setParams, authLoading, subscriptionLoading, user, roles, isTasker, subscribed]);

  const handlePlanClick = (planId: string) => {
    if (!user) {
      navigate(`/register/proposer?plan=${planId}`);
    } else if (planId === "free") {
      toast.info("אתם כבר רשומים בתוכנית החינמית");
    } else if (!isPaidPlan(planId)) {
      return;
    } else if (subscribed) {
      navigate(ROUTES.subscription);
    } else if (!isTasker) {
      toast.info("מנויים זמינים למציעי מטלות בלבד");
    } else {
      setCheckoutPlan(planId);
    }
  };

  const confirmCheckout = async () => {
    if (!checkoutPlan) return;
    const paymentTab = openPaymentTab();
    if (!paymentTab) { toast.error(PAYMENT_POPUP_BLOCKED); return; }
    setBusy(true);
    const result = await startCheckout(checkoutPlan);
    if (!result.ok) {
      paymentTab.close();
      setBusy(false);
      toast.error(paymentErrorText(result.code));
      return;
    }
    const opened = paymentTab.navigate(result.data.url);
    setBusy(false);
    setCheckoutPlan(null);
    if (opened) toast.info(PAYMENT_TAB_OPENED);
    else toast.error("דף התשלום נסגר או לא זמין. אפשר לנסות שוב.");
  };

  const confirmTrial = async () => {
    if (!checkoutPlan) return;
    const paymentTab = openPaymentTab();
    if (!paymentTab) { toast.error(PAYMENT_POPUP_BLOCKED); return; }
    setBusy(true);
    const result = await startTrial(checkoutPlan);
    if (!result.ok) {
      paymentTab.close();
      setBusy(false);
      toast.error(paymentErrorText(result.code));
      return;
    }
    const opened = paymentTab.navigate(result.data.url);
    setBusy(false);
    setCheckoutPlan(null);
    if (opened) toast.info(PAYMENT_TAB_OPENED);
    else toast.error("דף התשלום נסגר או לא זמין. אפשר לנסות שוב.");
  };

  return (
    <div className="min-h-screen relative overflow-hidden" dir="rtl">
      <div className="absolute inset-0 bg-muted" />
      <div className="absolute top-20 left-10 w-80 h-80 bg-primary/10 rounded-full blur-3xl animate-blob" />
      <div className="absolute bottom-20 right-10 w-96 h-96 bg-accent/10 rounded-full blur-3xl animate-blob animation-delay-2000" />

      <PageHeader title="תוכניות מנוי" />

      <div className="max-w-5xl mx-auto py-12 px-4 relative z-10">
        <div className="text-center mb-14">
          <h1 className="text-5xl font-extrabold text-foreground mb-3">תוכניות מנוי 🐝</h1>
          <p className="text-muted-foreground text-lg font-medium">בחרו את התוכנית שמתאימה לכם</p>
          {freeTaskAvailable && (
            <>
              <p
                className="mx-auto mt-6 max-w-xl rounded-3xl gradient-honey px-6 py-4 text-2xl font-black text-primary-foreground shadow-glow"
                data-testid="first-task-free"
              >
                🎁 המשימה הראשונה שלכם חינם
              </p>
              <p className="mt-2 text-sm text-muted-foreground">פעם אחת לכל משתמש, ובלי כרטיס אשראי.</p>
            </>
          )}
          {quoteError && <p role="status" className="mt-2 text-sm text-muted-foreground">לא הצלחנו לבדוק את הזכאות למשימה חינם. אפשר לרענן ולנסות שוב.</p>}
        </div>

        {subscribed && (
          <p className="text-center mb-8 text-sm">
            יש לכם מנוי פעיל.{" "}
            <Link to={ROUTES.subscription} className="font-bold underline text-primary-ink">
              לניהול המנוי
            </Link>
          </p>
        )}

        <div className="grid md:grid-cols-3 gap-6 mb-10">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className={`glass flex flex-col rounded-3xl p-8 border-2 card-hover relative ${
                plan.popular
                  ? "border-primary shadow-glow scale-105"
                  : "border-border"
              }`}
            >
              {plan.popular && (
                <Badge className="absolute -top-3 right-6 gradient-honey text-primary-foreground border-none px-4 py-1 text-sm font-extrabold rounded-xl">
                  הכי פופולרי ⭐
                </Badge>
              )}
              <h3 className="text-2xl font-extrabold text-foreground mb-1">{plan.name}</h3>
              <div className="flex items-baseline gap-1 mb-2">
                <span className="text-4xl font-black text-gradient-honey">{plan.price}</span>
                {plan.period && (
                  <span className="text-muted-foreground text-sm font-medium">{plan.period}</span>
                )}
              </div>
              <p className="text-muted-foreground text-sm mb-6">{plan.description}</p>
              <ul className="flex flex-col gap-2.5 mb-8">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-center gap-2 text-foreground text-sm font-medium">
                    <span className="text-primary-ink font-bold">✓</span> {f}
                  </li>
                ))}
              </ul>
              <Button
                onClick={() => handlePlanClick(plan.id)}
                className={`w-full py-5 mt-auto rounded-2xl font-extrabold text-lg border-none hover:scale-[1.02] transition-transform duration-300 ${
                  plan.popular
                    ? "gradient-honey text-primary-foreground"
                    : "bg-muted text-foreground hover:bg-muted/80"
                }`}
              >
                {plan.id === "free"
                  ? "התחילו בחינם"
                  : subscribed && subscription?.plan_id === plan.id
                    ? "המנוי שלכם"
                    : "הירשמו עכשיו"}
              </Button>
            </div>
          ))}
        </div>

        <p className="text-center text-muted-foreground text-sm max-w-lg mx-auto">
          מנוי הוא אפשרות ולא חובה. המחיר של כל מסלול הוא הסכום שייגבה בפועל לכל תקופה. עמלת פרסום מוחזרת אם המטלה לא אושרה, או נמחקה או בוטלה לפני שמבצע לקח אותה.
        </p>
        {fees?.insurance_enabled && (
          <p className="text-center text-muted-foreground text-sm max-w-lg mx-auto">
            🛡️ אפשר להוסיף ביטוח מטלות ב־{feeText(fees.insurance_fee)} למשימה, בעת פרסום המטלה. זמין בכל מסלול.
          </p>
        )}
      </div>

      <CheckoutConsentDialog
        open={checkoutPlan !== null}
        plan={checkoutPlan}
        busy={busy}
        onOpenChange={(open) => !open && setCheckoutPlan(null)}
        onConfirm={confirmCheckout}
        onStartTrial={trialEligible ? confirmTrial : undefined}
      />
    </div>
  );
};

export default Pricing;
