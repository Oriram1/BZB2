import { useEffect, useRef, useState } from "react";
import { Link, useParams, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import figmaBee from "@/assets/assistant/figma-bee.png";
import { toast } from "sonner";
import { PasswordInput } from "@/components/ui/password-input";
import { normalizePhone, isValidPhone, phoneIssue, MAX_AGE, formatPrice } from "@/lib/format";
import { ageOnDate } from "@/lib/birthDate";
import { supabase } from "@/integrations/supabase/client";
import { AlertTriangle } from "lucide-react";
import { isStrongPassword, passwordRequirementsMessage } from "@/lib/password";
import { PasswordStrength } from "@/components/PasswordStrength";
import { geocodeAddress } from "@/lib/geocodeAddress";
import GoogleMapPicker from "@/components/tasks/GoogleMapPicker";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { useAuth } from "@/contexts/AuthContext";
import { homePathFor, ROUTES } from "@/lib/routes";
import { roleSwitchQuestion, useRoleSwitch } from "@/hooks/useRoleSwitch";
import { logUserActivity } from "@/lib/activityLog";
import { isPaidPlan, periodShort, usePlans } from "@/lib/billing";
import { formFor, GENDER_LABEL, GENDER_OPTIONS, RECIPIENT, say, type Gender } from "@shared/gender.ts";


/** Supabase returns English auth errors; show the common ones in Hebrew. */
const hebrewAuthError = (message: string): string => {
  const m = message.toLowerCase();
  if (m.includes("already registered") || m.includes("already been registered"))
    return "לא ניתן להשלים הרשמה עם הפרטים האלה. אם כבר נרשמת, אפשר להתחבר או לאפס סיסמה";
  if (m.includes("database error saving new user"))
    return "לא ניתן להשלים הרשמה עם הפרטים האלה. אם כבר נרשמת, אפשר להתחבר או לאפס סיסמה";
  if (m.includes("weak_password") || m.includes("compromised") || m.includes("pwned"))
    return "הסיסמה הזו אינה בטוחה לשימוש. כדאי לבחור סיסמה אחרת וייחודית";
  if (m.includes("invalid format") || m.includes("validate email"))
    return "כתובת האימייל לא נראית תקינה";
  if (m.includes("password") && m.includes("6"))
    return "הסיסמה קצרה מדי. צריך לפחות 6 תווים";
  if (m.includes("rate limit") || m.includes("too many"))
    return "היו יותר מדי ניסיונות. כדאי לנסות שוב בעוד כמה דקות";
  return "ההרשמה לא הושלמה. כדאי לנסות שוב בעוד רגע";
};

/** Inline field error. role="alert" so screen readers announce it on submit. */
const FieldError = ({ id, message }: { id: string; message?: string }) =>
  message ? (
    <p id={`${id}-error`} role="alert" className="text-xs text-destructive font-medium mt-1">
      {message}
    </p>
  ) : null;

/** A numbered group of fields, so the long form reads as three short steps. */
const FormSection = ({ step, title, emoji, tone, children }: {
  step: number; title: string; emoji: string; tone: string; children: React.ReactNode;
}) => (
  <section className={`rounded-lg border-[1.2px] border-[#E9E9EB] bg-card p-[14px] ${tone}`} aria-labelledby={`section-${step}`}>
    <h2 id={`section-${step}`} className="mb-3 flex items-center gap-2 text-[15px] font-semibold leading-5 text-foreground">
      <span aria-hidden="true" className="grid h-6 w-6 place-items-center rounded-full bg-[#FFF2EE] text-xs font-semibold leading-4 text-primary">{step}</span>
      {title}
    </h2>
    <div className="flex flex-col gap-4">{children}</div>
  </section>
);

/** Today as YYYY-MM-DD in Israel: the latest date a birth date may be. */
const todayInIsrael = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });

async function loadAgeLimits() {
  const { data, error } = await supabase.rpc("get_role_age_limits");
  if (error || !data?.some((row) => row.role === "bee") || !data.some((row) => row.role === "tasker")) {
    throw new Error("role_age_limits_unavailable");
  }
  return data;
}

const Register = () => {
  const { role } = useParams<{ role: string }>();
  const [searchParams] = useSearchParams();
  const planId = searchParams.get("plan") || "";
  const paidPlan = isPaidPlan(planId);
  const { plans: livePlans } = usePlans();
  const selectedPlan = paidPlan ? livePlans[planId] : undefined;
  // The price comes from the plans table; until it loads the plan is named without one.
  const planLabel = selectedPlan
    ? `${selectedPlan.name} (${formatPrice(selectedPlan.price)} ₪ ${periodShort(selectedPlan.periodMonths)})`
    : planId === "annual" ? "שנתי" : "רבעוני";
  const navigate = useNavigate();
  const { user, roles, activeRole, refreshUserState } = useAuth();
  const isGoogleSignup =
    user?.app_metadata.provider === "google" ||
    user?.identities?.some((identity) => identity.provider === "google") === true;
  const isWorker = role === "worker" || role === "bee";
  const requestedRole = isWorker ? "bee" : "tasker";
  const existingRole = roles.find((value) => value === "bee" || value === "tasker" || value === "parent");
  const title = isWorker
    ? "הרשמה לביצוע מטלות"
    : paidPlan
    ? `הרשמה למנוי ${planLabel}`
    : "הרשמה לפרסום מטלות";
  const [agreed, setAgreed] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [ageLimits, setAgeLimits] = useState<Awaited<ReturnType<typeof loadAgeLimits>>>();
  const [ageLimitsFailed, setAgeLimitsFailed] = useState(false);
  const [ageTouched, setAgeTouched] = useState(false);
  const [alsoPublisher, setAlsoPublisher] = useState(false);
  /** A publisher who is 18 or older ticks this instead of giving a birth date. */
  const [adultDeclared, setAdultDeclared] = useState(false);
  const [additionalBirthDate, setAdditionalBirthDate] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [form, setForm] = useState({
    firstName: "", lastName: "", age: "", address: "", gender: "" as Gender | "",
    email: "", phone: "", password: "",
  });
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [addressLoading, setAddressLoading] = useState(false);
  const [addressPosition, setAddressPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [phoneTaken, setPhoneTaken] = useState(false);
  const { switching: switchingRole, switchTo: switchRole } = useRoleSwitch();

  /**
   * An existing account adding a second role already gave its age at signup,
   * so it is asked again only when nothing usable is on file: the publisher
   * role takes a birth date or the "18+" declaration, the performer role a
   * birth date. null while unknown.
   */
  const [hasBirthDate, setHasBirthDate] = useState<boolean | null>(null);
  /** Adding the publisher role without a birth date: "I am 18 or older". */
  const [additionalAdult, setAdditionalAdult] = useState(false);
  const addingRole = Boolean(user && existingRole && !roles.includes(requestedRole));
  useEffect(() => {
    if (!addingRole) return;
    let cancelled = false;
    void supabase.rpc("my_guardian_status").then(({ data, error }) => {
      if (cancelled) return;
      const status = data as { has_birth_date?: boolean; tasker_age_known?: boolean } | null;
      const known = requestedRole === "tasker" ? status?.tasker_age_known ?? status?.has_birth_date : status?.has_birth_date;
      // On a failed read, offer the field: the server still enforces the rule.
      setHasBirthDate(!error && known === true);
    });
    return () => { cancelled = true; };
  }, [addingRole, requestedRole]);

  useEffect(() => {
    let cancelled = false;
    void loadAgeLimits().then(
      (limits) => { if (!cancelled) setAgeLimits(limits); },
      () => { if (!cancelled) setAgeLimitsFailed(true); },
    );
    return () => { cancelled = true; };
  }, []);

  const limit = ageLimits?.find((item) => item.role === requestedRole);
  const taskerLimit = ageLimits?.find((item) => item.role === "tasker");
  const maxAge = limit?.max_age ?? MAX_AGE;
  const minAge = limit?.min_age;
  const rangeHint = limit?.max_age == null ? `ההרשמה מגיל ${minAge}` : `ההרשמה בגילים ${minAge} עד ${maxAge}`;

  useEffect(() => {
    if (!isGoogleSignup || !user) return;
    const metadata = user.user_metadata;
    setForm((current) => ({
      ...current,
      email: current.email || user.email || "",
      firstName: current.firstName || metadata.full_name?.split(" ")[0] || metadata.name?.split(" ")[0] || "",
      lastName: current.lastName || metadata.full_name?.split(" ").slice(1).join(" ") || "",
    }));
  }, [isGoogleSignup, user]);

  /**
   * A shared number is legitimate here — a parent and child, or two siblings
   * using one phone — so this warns and lets the user through rather than
   * blocking. Admins get a screen listing the shared numbers to spot abuse.
   */
  useEffect(() => {
    const phone = normalizePhone(form.phone);
    if (!isValidPhone(phone)) {
      setPhoneTaken(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const { count } = await supabase
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("phone", phone);
      if (!cancelled) setPhoneTaken((count ?? 0) > 0);
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [form.phone]);

  if (addingRole && existingRole) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" dir="rtl">
        <section className="w-full max-w-md rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-5 text-center shadow-[0_1px_8px_rgba(0,0,0,0.06)]">
          <img src={figmaBee} alt="" aria-hidden="true" className="mx-auto mb-4 size-16 object-contain" />
          <h1 className="text-[22px] font-semibold leading-7 text-foreground">החשבון כבר רשום</h1>
          <p className="mt-4 text-muted-foreground">
            {roleSwitchQuestion(existingRole, requestedRole)}
          </p>
          {hasBirthDate === false && requestedRole === "tasker" && <div className="mt-4 flex items-center gap-2 text-right"><input id="additional-adult" type="checkbox" className="h-5 w-5 accent-primary" checked={additionalAdult} onChange={(event) => setAdditionalAdult(event.target.checked)} /><Label htmlFor="additional-adult">אני בן/בת 18 ומעלה</Label></div>}
          {hasBirthDate === false && !(requestedRole === "tasker" && additionalAdult) && <div className="mt-4 text-right">
            <Label htmlFor="additional-birth-date">תאריך לידה (יום / חודש / שנה)</Label>
            <Input id="additional-birth-date" type="date" dir="ltr" min="1900-01-01" max={todayInIsrael()} value={additionalBirthDate} onChange={(event) => setAdditionalBirthDate(event.target.value)} />
            <p className="mt-1 text-xs text-muted-foreground">תאריך הלידה עוד לא נשמר בחשבון. לתיקון תאריך שנשמר יש לפנות לתמיכה.</p>
          </div>}
          <div className="mt-7 flex gap-3">
            <Button variant="outline" className="h-12 flex-1 rounded-full" onClick={() => navigate(homePathFor(activeRole), { replace: true })}>
              להישאר
            </Button>
            <Button
              className="h-12 flex-1 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={switchingRole || hasBirthDate === null}
              onClick={() => void (async () => {
                const declaresAdult = hasBirthDate === false && requestedRole === "tasker" && additionalAdult;
                if (declaresAdult) {
                  const { error } = await supabase.rpc("declare_adult");
                  if (error) { toast.error("לא הצלחנו לשמור את האישור. נסו שוב."); return; }
                }
                if (hasBirthDate === false && !declaresAdult && !additionalBirthDate) { toast.error(requestedRole === "tasker" ? "סמנו שאתם מעל 18, או הזינו תאריך לידה" : "חסר תאריך לידה"); return; }
                if (hasBirthDate === false && !declaresAdult && additionalBirthDate) {
                  const age = ageOnDate(additionalBirthDate, todayInIsrael());
                  if (age === null || !limit || age < limit.min_age || age > maxAge) { toast.error(limit ? rangeHint : "טווח הגילים לא זמין כרגע"); return; }
                  const { error } = await supabase.rpc("set_my_birth_date", { _birth_date: additionalBirthDate });
                  if (error) { toast.error(error.message.includes("birth_date_already_set") ? "תאריך הלידה שונה מזה שנשמר. לתיקון יש לפנות לתמיכה." : "לא הצלחנו לשמור את תאריך הלידה"); return; }
                }
                await switchRole(requestedRole);
              })()}
            >
              {switchingRole ? "מעדכנים..." : "הוספת תפקיד"}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const updateField = (key: string, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: "" } : e));
  };

  const handleAddressBlur = async () => {
    if (!form.address.trim()) return;
    setAddressLoading(true);
    const formattedAddress = await geocodeAddress(form.address);
    if (formattedAddress) {
      updateField("address", formattedAddress.formattedAddress);
      setAddressPosition({ lat: formattedAddress.lat, lng: formattedAddress.lng });
    }
    setAddressLoading(false);
  };

  const resolveAddressBeforeSubmit = async () => {
    if (!form.address.trim() || addressPosition) return addressPosition;
    setAddressLoading(true);
    const result = await geocodeAddress(form.address);
    setAddressLoading(false);
    if (!result) return null;
    updateField("address", result.formattedAddress);
    setAddressPosition({ lat: result.lat, lng: result.lng });
    return { lat: result.lat, lng: result.lng };
  };


  // A phone number that can no longer become valid is flagged as it is typed;
  // one that is merely short waits until the field loses focus.
  const phoneProblem = phoneIssue(form.phone);
  const phoneLiveError =
    phoneProblem === "invalid" || (phoneProblem === "incomplete" && phoneTouched)
      ? "מספר הטלפון לא תקין. לדוגמה: 050-000-0000"
      : undefined;
  const age = ageOnDate(form.age, todayInIsrael());
  /** The birth date is skipped only for a publisher who declared 18+. */
  const skipsBirthDate = !isWorker && adultDeclared;
  const ageBlockMessage = !skipsBirthDate && limit && ageTouched && form.age && (age === null || age < limit.min_age || age > maxAge)
    ? `יש להזין תאריך לידה תקין. ${rangeHint}` : undefined;

  /** Every rule in one place. Returns a message per invalid field. */
  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.firstName.trim()) next.firstName = "חסר שם פרטי";
    if (!form.lastName.trim()) next.lastName = "חסר שם משפחה";

    if (skipsBirthDate) { /* declared 18+: no birth date to check */ }
    else if (!form.age.trim()) next.age = isWorker ? "חסר תאריך לידה" : "סמנו שאתם מעל 18, או הזינו תאריך לידה";
    else if (!limit) next.age = "טווח הגילים להרשמה עדיין לא זמין";
    else if (age === null || age < limit.min_age || age > maxAge) next.age = rangeHint;

    if (!form.gender) next.gender = "צריך לבחור אחת מהאפשרויות";

    if (!form.address.trim() && !addressPosition) next.address = "בחרו מיקום במפה או הזינו כתובת";

    if (!form.email.trim()) next.email = "חסרה כתובת אימייל";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim()))
      next.email = "כתובת האימייל לא נראית תקינה";

    if (!form.phone.trim()) next.phone = "חסר מספר טלפון";
    else if (!isValidPhone(form.phone)) next.phone = "מספר הטלפון לא תקין. לדוגמה: 050-000-0000";

    if (!isGoogleSignup) {
      if (!form.password) next.password = "חסרה סיסמה";
      else if (!isStrongPassword(form.password)) next.password = passwordRequirementsMessage;
    }

    if (!agreed) next.terms = "כדי להמשיך צריך לאשר את תנאי השימוש";

    return next;
  };

  const finishRegistration = async (resolvedPosition = addressPosition) => {
    setLoading(true);
    const appRole = isWorker ? "bee" : "tasker";
    let data: { user: typeof user; session: unknown };
    let error: { message: string } | null = null;
    if (isGoogleSignup && user) {
      data = { user, session: null };
    } else {
      const signup = await supabase.auth.signUp({
        email: form.email,
        password: form.password,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            first_name: form.firstName, last_name: form.lastName, app_role: appRole,
            ...(skipsBirthDate ? { adult_declared: true } : { birth_date: form.age }),
            signup_details: {
              address: form.address, phone: normalizePhone(form.phone), gender: form.gender,
              latitude: resolvedPosition?.lat ?? null, longitude: resolvedPosition?.lng ?? null,
              marketing_consent: marketingConsent, also_publisher: isWorker && alsoPublisher,
            },
          },
        },
      });
      data = signup.data;
      error = signup.error;
    }

    if (error) {
      // Do not query account existence after an auth failure.
      toast.error(hebrewAuthError(error.message));
      setLoading(false);
      return;
    }

    if (data.user && !data.session && !isGoogleSignup) {
      setLoading(false);
      toast.success("ההרשמה נוצרה! בדקו את האימייל ואשרו את החשבון כדי להתחבר 📧");
      navigate(ROUTES.login);
      return;
    }

    let pendingGuardian = false;
    if (data.user) {
      if (data.session || isGoogleSignup) {
        const { error: birthError } = skipsBirthDate
          ? await supabase.rpc("declare_adult")
          : await supabase.rpc("set_my_birth_date", { _birth_date: form.age });
        if (birthError) { toast.error(skipsBirthDate ? "החשבון נוצר, אבל אישור הגיל לא נשמר. יש לפנות לתמיכה." : "החשבון נוצר, אבל תאריך הלידה לא נשמר. יש לפנות לתמיכה."); setLoading(false); return; }
      }
      if (isGoogleSignup) {
        await supabase.auth.updateUser({
          data: {
            first_name: form.firstName, last_name: form.lastName, app_role: appRole,
            requested_guardian_flow: (appRole === "tasker" && !skipsBirthDate) || alsoPublisher,
          },
        });
      }
      const { error: profileError } = await supabase.from("profiles").update({
        age,
        address: form.address || null,
        latitude: resolvedPosition?.lat ?? null,
        longitude: resolvedPosition?.lng ?? null,
        gender: (form.gender || "unspecified") as Gender,
        phone: normalizePhone(form.phone),
        marketing_consent: marketingConsent,
      }).eq("user_id", data.user.id);

      if (profileError) {
        toast.error("החשבון נוצר, אבל פרטי הפרופיל לא נשמרו במלואם");
      }

      logUserActivity(data.user.id, "signup", {
        details: { role: appRole, method: isGoogleSignup ? "google" : "password" },
      });

      const selected = await supabase.rpc("switch_my_role", { target_role: appRole });
      if (selected.error?.message === "guardian_consent_required") pendingGuardian = true;
      else if (selected.error) {
        toast.error(selected.error.message === "role_age_restricted" ? "הגיל מחוץ לטווח לתפקיד" : "לא הצלחנו להפעיל את התפקיד");
        setLoading(false);
        return;
      }
      if (isWorker && alsoPublisher) {
        const second = await supabase.rpc("switch_my_role", { target_role: "tasker" });
        if (second.error?.message === "guardian_consent_required") pendingGuardian = true;
        else if (second.error) toast.error("החשבון נוצר, אבל לא הצלחנו להוסיף תפקיד מציע");
        else {
          const restore = await supabase.rpc("switch_my_role", { target_role: "bee" });
          if (restore.error) toast.error("התפקיד נוסף, אבל לא הצלחנו לבחור את מצב המבצע");
        }
      }
    }

    // The auth listener may have read roles before the insert above landed.
    if (data.session || isGoogleSignup) await refreshUserState(data.user ?? undefined);

    setLoading(false);

    // Email confirmation is currently off, so signUp returns a live session and
    // the user is already signed in. Branch on the session rather than assuming:
    // when confirmation is turned back on, this same code sends them to log in.
    // A paid plan picked before registering continues to the consent step and
    // the card page rather than dropping the customer on their home screen.
    const afterSignup = pendingGuardian ? ROUTES.guardianConsent : paidPlan && appRole === "tasker"
      ? `/pricing?plan=${planId}&checkout=1`
      : homePathFor(appRole);

    if (isGoogleSignup) {
      toast.success("ברוכים הבאים ל־BZB! 🐝");
      navigate(afterSignup, { replace: true });
      return;
    }

    if (data.session) {
      toast.success("ברוכים הבאים ל־BZB! 🐝");
      navigate(afterSignup, { replace: true });
      return;
    }

    toast.success("ההרשמה נוצרה! בדקו את האימייל ואשרו את החשבון כדי להתחבר 📧");
    navigate(ROUTES.login);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const found = validate();
    setErrors(found);

    const firstInvalid = Object.keys(found).find((key) => found[key]);
    if (firstInvalid) {
      window.requestAnimationFrame(() => errorSummaryRef.current?.focus());
      return;
    }

    const resolvedPosition = await resolveAddressBeforeSubmit();
    await finishRegistration(resolvedPosition);
  };

  const fieldClass = "mt-1 h-12 rounded-lg border-[1.2px] bg-background text-base focus-visible:border-primary focus-visible:ring-primary";

  return (
    <div className="figma bg-background min-h-screen py-6 px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-8 relative overflow-hidden" dir="rtl">
      <div className="figma-honeycomb pointer-events-none fixed inset-x-0 bottom-0 h-[min(542px,65vh)]" aria-hidden="true" />

      <div className="relative z-10 w-full max-w-lg mx-auto rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-5 shadow-[0_1px_8px_rgba(0,0,0,0.06)]">
        <div className="flex flex-col items-center gap-3 mb-6 text-center">
          <Link to="/" aria-label="לדף הבית">
            <img src={figmaBee} alt="" aria-hidden="true" className="size-16 object-contain" />
          </Link>
          <h1 className="text-[22px] font-semibold leading-7 text-foreground">{title}</h1>
        </div>

        {!isGoogleSignup && <div className="mb-5"><GoogleAuthButton role={isWorker ? "bee" : "tasker"} /></div>}

        <div className="flex items-center gap-3 mb-5">
          <div className="flex-1 h-px bg-[#E9E9EB]" />
          <span className="text-xs leading-[18px] text-[#565658]/65">או עם אימייל</span>
          <div className="flex-1 h-px bg-[#E9E9EB]" />
        </div>

        {/* noValidate: the browser's own check blocks submit and shows an English
            tooltip, which meant our Hebrew messages never ran. Validation is ours. */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
          <p className="text-xs leading-[18px] text-[#565658]/65 text-center">כל השדות חובה, למעט אישור קבלת עדכונים.</p>
          {Object.values(errors).some(Boolean) && (
            <div ref={errorSummaryRef} tabIndex={-1} role="alert" className="rounded-lg bg-[#FCEFEF] p-[14px] text-sm text-foreground focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-destructive">
              <p className="text-sm font-semibold leading-5 text-[#D93336]">חסרים עוד כמה פרטים</p>
              <ul className="mt-2 space-y-1.5">
                {Object.entries(errors).filter(([, message]) => message).map(([key, message]) => (
                  <li key={key} className="flex items-start gap-2">
                    <span aria-hidden="true" className="mt-0.5 text-destructive">●</span>
                    <a className="font-medium underline underline-offset-2" href={`#${key}`} onClick={(event) => { event.preventDefault(); document.getElementById(key)?.focus(); document.getElementById(key)?.scrollIntoView({ block: "center" }); }}>{message}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <FormSection step={1} title="קצת עליך" emoji="" tone="">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="firstName" className="font-bold">שם פרטי</Label>
                <Input id="firstName" value={form.firstName} onChange={(e) => updateField("firstName", e.target.value)} autoComplete="given-name" className={fieldClass} aria-invalid={!!errors.firstName} aria-describedby={errors.firstName ? "firstName-error" : undefined} />
                <FieldError id="firstName" message={errors.firstName} />
              </div>
              <div>
                <Label htmlFor="lastName" className="font-bold">שם משפחה</Label>
                <Input id="lastName" value={form.lastName} onChange={(e) => updateField("lastName", e.target.value)} autoComplete="family-name" className={fieldClass} aria-invalid={!!errors.lastName} aria-describedby={errors.lastName ? "lastName-error" : undefined} />
                <FieldError id="lastName" message={errors.lastName} />
              </div>
            </div>
            {!isWorker && <div className="flex items-center gap-2"><input id="adult-declared" type="checkbox" className="h-5 w-5 accent-primary" checked={adultDeclared} onChange={(event) => { setAdultDeclared(event.target.checked); setErrors((e) => (e.age ? { ...e, age: "" } : e)); }} /><Label htmlFor="adult-declared" className="font-bold">אני בן/בת 18 ומעלה</Label></div>}
            {!skipsBirthDate && <div>
              {!isWorker && <p className="mb-1 text-xs text-muted-foreground">מתחת לגיל 18? הזינו תאריך לידה. נדרש אישור של הורה.</p>}
              <Label htmlFor="age" className="font-bold">תאריך לידה (יום / חודש / שנה)</Label>
              <Input id="age" type="date" dir="ltr" min="1900-01-01" max={todayInIsrael()} value={form.age} onBlur={() => setAgeTouched(true)} onChange={(e) => { updateField("age", e.target.value); setAlsoPublisher(false); }} className={fieldClass} aria-invalid={!!(errors.age || ageBlockMessage)} aria-describedby={errors.age || ageBlockMessage ? "age-error" : "age-hint"} />
              {errors.age || ageBlockMessage
                ? <FieldError id="age" message={errors.age || ageBlockMessage} />
                : <p id="age-hint" className="text-xs text-muted-foreground mt-1">{limit ? `${rangeHint}. לתיקון תאריך הלידה לאחר ההרשמה יש לפנות לתמיכה.` : ageLimitsFailed ? "טווח הגילים לא זמין. רעננו את המסך ונסו שוב." : "טוענים את טווח הגילים..."}</p>}
              {isWorker && age !== null && taskerLimit && age >= taskerLimit.min_age && age <= (taskerLimit.max_age ?? MAX_AGE) && <div className="mt-3 flex items-center gap-2"><input id="also-publisher" type="checkbox" className="h-5 w-5 accent-primary" checked={alsoPublisher} onChange={(event) => setAlsoPublisher(event.target.checked)} /><Label htmlFor="also-publisher">ארצה גם להציע מטלות</Label></div>}
            </div>}
            <div>
              <Label htmlFor="gender" className="font-bold">מין</Label>
              {/* Asked at signup because Hebrew inflects every message the app
                  later sends. "מעדיפ/ה לא לציין" is a real answer — it reads in
                  the plural, the same as anyone we cannot identify. */}
              <div id="gender" role="radiogroup" aria-label="מין" className="mt-1 grid grid-cols-3 gap-2">
                {GENDER_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={form.gender === option}
                    onClick={() => updateField("gender", option)}
                    className={`h-12 rounded-full border-[1.2px] px-2 text-sm leading-5 transition-colors active:opacity-80 ${
                      form.gender === option
                        ? "border-primary bg-[#FFF2EE] font-medium text-foreground"
                        : "border-[#E6E6E8] bg-card text-muted-foreground hover:border-primary/50"
                    }`}
                  >
                    {GENDER_LABEL[option]}
                  </button>
                ))}
              </div>
              {errors.gender && <FieldError id="gender" message={errors.gender} />}
            </div>
          </FormSection>

          <FormSection step={2} title="איפה גרים?" emoji="" tone="">
            <div>
              <Label htmlFor="address" className="font-bold">כתובת</Label>
              <p className="text-xs text-muted-foreground mt-1">הכתובת משמשת להצגת מטלות באזור שלך.</p>
              <Input
                id="address"
                value={form.address}
                onChange={(e) => updateField("address", e.target.value)}
                onBlur={handleAddressBlur}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddressBlur(); } }}
                placeholder="אפשר להזין כתובת או לבחור נקודה במפה"
                autoComplete="street-address"
                className={fieldClass}
                aria-invalid={!!errors.address}
                aria-describedby={errors.address ? "address-error" : undefined}
              />
              {addressLoading && <p className="text-xs text-muted-foreground mt-1">מאתר את הכתובת...</p>}
              <div className="mt-3">
                <GoogleMapPicker
                  lat={addressPosition?.lat ?? null}
                  lng={addressPosition?.lng ?? null}
                  onLocationSelect={(lat, lng) => setAddressPosition({ lat, lng })}
                  onAddressFound={(address) => updateField("address", address)}
                />
              </div>
              <FieldError id="address" message={errors.address} />
            </div>
          </FormSection>

          <FormSection step={3} title="איך נשארים בקשר?" emoji="" tone="">
            <div>
              <Label htmlFor="email" className="font-bold">אימייל</Label>
              <Input id="email" type="email" value={form.email} onChange={(e) => updateField("email", e.target.value)} placeholder="email@example.com" autoComplete="email" className={fieldClass} dir="ltr" aria-invalid={!!errors.email} aria-describedby={errors.email ? "email-error" : undefined} />
              <FieldError id="email" message={errors.email} />
            </div>
            <div>
              <Label htmlFor="phone" className="font-bold">טלפון</Label>
              <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onBlur={() => setPhoneTouched(true)} onChange={(e) => updateField("phone", e.target.value)} placeholder="050-000-0000" className={fieldClass} dir="ltr" aria-invalid={!!(errors.phone || phoneLiveError)} aria-describedby={errors.phone || phoneLiveError ? "phone-error" : undefined} />
              <FieldError id="phone" message={errors.phone || phoneLiveError} />
              {phoneTaken && !errors.phone && !phoneLiveError && (
                <p className="mt-1.5 flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-500">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>המספר הזה כבר רשום במערכת. אפשר להמשיך — אבל אם זו טעות, כדאי לתקן עכשיו.</span>
                </p>
              )}
            </div>
            {!isGoogleSignup && <div>
              <Label htmlFor="password" className="font-bold">סיסמה</Label>
              <PasswordInput
                id="password"
                value={form.password}
                onChange={(e) => updateField("password", e.target.value)}
                autoComplete="new-password"
                className={fieldClass}
                aria-invalid={!!errors.password}
                aria-describedby={errors.password ? "password-error" : "password-hint"}
              />
              <PasswordStrength password={form.password} />
              {errors.password
                ? <FieldError id="password" message={errors.password} />
                : <p id="password-hint" className="text-xs text-muted-foreground mt-1">{passwordRequirementsMessage}</p>}
            </div>}
          </FormSection>

          <div className="flex flex-col gap-3 rounded-lg bg-[#F0EFF5] p-[14px]">
            <div>
              <div className="flex items-center gap-2">
                <input type="checkbox" id="terms" checked={agreed} onChange={(event) => { setAgreed(event.target.checked); setErrors((e) => ({ ...e, terms: "" })); }} className="h-5 w-5 accent-primary" aria-invalid={!!errors.terms} aria-describedby={errors.terms ? "terms-error" : undefined} />
                <Label htmlFor="terms" className="text-sm text-muted-foreground cursor-pointer">
                  אנו מאשרים את{" "}
                  <Link to="/terms" className="font-medium text-primary" target="_blank">תנאי השימוש</Link>
                  {" "}ואת{" "}
                  <Link to="/privacy" className="font-medium text-primary" target="_blank">מדיניות הפרטיות</Link>
                </Label>
              </div>
              <FieldError id="terms" message={errors.terms} />
            </div>

            <div className="flex items-center gap-2">
              <input type="checkbox" id="marketing" checked={marketingConsent} onChange={(event) => setMarketingConsent(event.target.checked)} className="h-5 w-5 accent-primary" />
              <Label htmlFor="marketing" className="text-sm text-muted-foreground cursor-pointer">
                אני {say(formFor(form.gender), RECIPIENT.agree)} לקבל עדכונים, הצעות ודברי פרסומת מ-BZB בדוא"ל, SMS והודעות פוש (רשות)
              </Label>
            </div>
          </div>

          <Button type="submit" disabled={loading || !limit} className="w-full h-12 rounded-full border-none bg-primary text-sm font-medium leading-5 text-primary-foreground hover:bg-primary/90">
            {loading ? "נרשמים..." : paidPlan ? "אישור והמשך לתשלום" : "הרשמה"}
          </Button>

          <p className="text-center text-[13px] leading-[18px] text-[#565658]">
            כבר רשומים?{" "}
            <Link to={ROUTES.login} className="font-medium text-primary">
              התחברו
            </Link>
          </p>
        </form>
      </div>

    </div>
  );
};

export default Register;

