import { ageRangeText, useRoleAgeLimits } from "@/lib/roleAgeLimits";
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { PasswordInput } from "@/components/ui/password-input";
import { normalizePhone, isValidPhone, phoneIssue, isValidEmail, MAX_AGE, formatPrice } from "@/lib/format";
import { ageOnDate } from "@/lib/birthDate";
import { supabase } from "@/integrations/supabase/client";
import { AlertTriangle } from "lucide-react";
import { isStrongPassword, passwordRequirementsMessage } from "@/lib/password";
import { PasswordStrength } from "@/components/PasswordStrength";
import { geocodeAddress } from "@/lib/geocodeAddress";
import GoogleMapPicker from "@/components/tasks/GoogleMapPicker";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import AuthLayout from "@/components/AuthLayout";
import FormSection from "@/components/FormSection";
import { RoleToggle } from "@/components/RoleToggle";
import type { GoogleSignupRole } from "@/lib/googleAuth";
import { FIGMA_CARD, FIGMA_FIELD, FIGMA_LABEL, FIGMA_LINK, FIGMA_PRIMARY_BUTTON } from "@/lib/figmaField";
import { signUpError } from "@/lib/authErrors";
import { useAuth } from "@/contexts/AuthContext";
import { homePathFor, registerPath, ROUTES } from "@/lib/routes";
import { AddRoleDialog } from "@/components/AddRoleDialog";
import { onboardingSeen } from "@/lib/onboarding";
import Onboarding from "@/pages/Onboarding";
import { logUserActivity } from "@/lib/activityLog";
import { isPaidPlan, periodShort, usePlans } from "@/lib/billing";
import { formFor, GENDER_LABEL, GENDER_OPTIONS, RECIPIENT, say, type Gender } from "@shared/gender.ts";

/** Inline field error. role="alert" so screen readers announce it on submit. */
const FieldError = ({ id, message }: { id: string; message?: string }) =>
  message ? (
    <p id={`${id}-error`} role="alert" className="mt-1 text-xs font-medium leading-[18px] text-destructive">
      {message}
    </p>
  ) : null;

const START_ROLES: { value: GoogleSignupRole; label: string }[] = [
  { value: "tasker", label: "פרסום מטלות" },
  { value: "bee", label: "ביצוע מטלות" },
];

/** The category chip from the task board, with the active state drawn there. */
const chipClass = (selected: boolean) => `min-h-11 rounded-[25px] border-[1.2px] px-2 text-sm font-medium leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
  selected ? "border-[#E86E40] bg-[#FCE9E2] text-[#191919]" : "border-[#E9E9EB] bg-card text-[#39374A] hover:border-primary"
}`;

const inRange = (limit: { min_age: number; max_age: number | null }, age: number) =>
  age >= limit.min_age && age <= (limit.max_age ?? MAX_AGE);

const HINT = "mt-1 text-xs leading-[18px] text-muted-foreground";
const EARLIEST_BIRTH_DATE = "1900-01-01";
const CHECK_EMAIL = "החשבון נוצר! שלחנו אליך אימייל. אחרי אישור הכתובת אפשר להתחבר 📧";

/** Today as YYYY-MM-DD in Israel: the latest date a birth date may be. */
const todayInIsrael = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });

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
  const { user, roles, activeRole, loading: authLoading, refreshUserState } = useAuth();
  const isGoogleSignup =
    user?.app_metadata.provider === "google" ||
    user?.identities?.some((identity) => identity.provider === "google") === true;
  // Some links name the role in the address; the welcome screen has one button for both, so the form asks.
  const urlRole: GoogleSignupRole | null = role ? (role === "worker" || role === "bee" ? "bee" : "tasker") : null;
  const [pickedRole, setPickedRole] = useState<GoogleSignupRole | null>(null);
  const [form, setForm] = useState({
    firstName: "", lastName: "", age: "", address: "", gender: "" as Gender | "",
    email: "", phone: "", password: "",
  });
  const { data: loadedLimits, isError: ageLimitsFailed } = useRoleAgeLimits();
  const ageLimits = ageLimitsFailed ? undefined : loadedLimits;
  // A year still being typed ("0200") is not an age yet.
  const age = form.age >= EARLIEST_BIRTH_DATE ? ageOnDate(form.age, todayInIsrael()) : null;
  const allowedRoles = ageLimits && age !== null
    ? START_ROLES.map(({ value }) => value).filter((value) => inRange(ageLimits[value], age))
    : [];
  // The age decides which roles are open; with only one there is nothing to choose.
  const chosenRole = allowedRoles.length === 1 ? allowedRoles[0] : allowedRoles.find((value) => value === pickedRole) ?? null;
  const requestedRole = urlRole ?? chosenRole;
  const isWorker = requestedRole === "bee";
  const existingRole = roles.find((value) => value === "bee" || value === "tasker" || value === "parent");
  const title = !role
    ? "יצירת חשבון"
    : isWorker
    ? "יצירת חשבון לביצוע מטלות"
    : paidPlan
    ? `יצירת חשבון למנוי ${planLabel}`
    : "יצירת חשבון לפרסום מטלות";
  const [agreed, setAgreed] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  /** Blocks a second submit in the same tick, before `loading` reaches the button. */
  const submittingRef = useRef(false);
  const [ageTouched, setAgeTouched] = useState(false);
  const [alsoPublisher, setAlsoPublisher] = useState(false);
  const [introPending, setIntroPending] = useState(() => !onboardingSeen());
  const [phoneTouched, setPhoneTouched] = useState(false);
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [addressLoading, setAddressLoading] = useState(false);
  const [addressPosition, setAddressPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [phoneTaken, setPhoneTaken] = useState(false);
  const addingRole = Boolean(user && existingRole && requestedRole && !roles.includes(requestedRole));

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

  if (addingRole && existingRole && requestedRole) {
    return (
      <div className="figma min-h-screen bg-background" dir="rtl">
        <AddRoleDialog current={existingRole} target={requestedRole} onCancel={() => navigate(homePathFor(activeRole), { replace: true })} />
      </div>
    );
  }

  // A new publisher gets the introduction once. The address may name the role;
  // otherwise it is known from the birth date, and waits until that field is left
  // so typing is not cut off. The form's state lives here, so nothing is lost.
  if (introPending && !authLoading && !existingRole && requestedRole === "tasker" && (urlRole || ageTouched)) {
    return <Onboarding onDone={() => setIntroPending(false)} />;
  }

  const updateField = (key: string, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] || e.form ? { ...e, [key]: "", form: "" } : e));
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
  /** Marketing is offered only to adults; the database refuses it for minors anyway. */
  const marketingEligible = age !== null && age >= 18;
  const ageRules = ageLimits
    ? START_ROLES.map(({ value, label }) => `${label}: ${ageRangeText(ageLimits[value])}.`)
    : [];
  /** What is wrong with a complete birth date, or undefined while it is fine or still being typed. */
  const ageProblem = !form.age || !ageLimits ? undefined
    : age === null || age > MAX_AGE ? "תאריך הלידה לא תקין"
    : urlRole ? (allowedRoles.includes(urlRole) ? undefined : `הגיל לא מתאים לתפקיד הזה. ההרשמה ${ageRangeText(ageLimits[urlRole])}.`)
    : allowedRoles.length === 0 ? `אי אפשר לפתוח חשבון בגיל הזה. ${ageRules.join(" ")}` : undefined;
  const ageError = errors.age || (age !== null || ageTouched ? ageProblem : undefined);
  /** The address asked for a role this age cannot have, but the other one is open. */
  const otherRole = urlRole && age !== null && !allowedRoles.includes(urlRole)
    ? START_ROLES.find(({ value }) => allowedRoles.includes(value)) : undefined;

  /** Every rule in one place. Returns a message per invalid field. */
  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.age.trim()) next.age = "חסר תאריך לידה";
    else if (!ageLimits) next.age = "טווח הגילים עדיין לא זמין";
    else if (ageProblem) next.age = ageProblem;
    else if (!requestedRole) next.role = "צריך לבחור תפקיד";

    if (!form.firstName.trim()) next.firstName = "חסר שם פרטי";
    if (!form.lastName.trim()) next.lastName = "חסר שם משפחה";

    if (!form.gender) next.gender = "צריך לבחור אחת מהאפשרויות";

    if (!form.address.trim() && !addressPosition) next.address = "צריך להזין כתובת או לבחור נקודה במפה";

    if (!form.email.trim()) next.email = "חסרה כתובת אימייל";
    else if (!isValidEmail(form.email)) next.email = "כתובת האימייל לא נראית תקינה. לדוגמה: name@example.com";

    if (!form.phone.trim()) next.phone = "חסר מספר טלפון";
    else if (!isValidPhone(form.phone)) next.phone = "מספר הטלפון לא תקין. לדוגמה: 050-000-0000";

    if (!isGoogleSignup) {
      if (!form.password) next.password = "חסרה סיסמה";
      else if (!isStrongPassword(form.password)) next.password = passwordRequirementsMessage;
    }

    if (!agreed) next.terms = "כדי להמשיך צריך לאשר את תנאי השימוש";

    return next;
  };

  /** Field errors go to the summary at the top; a failure of the whole form is shown beside the button. */
  const showErrors = (found: Record<string, string>) => {
    setErrors(found);
    if (Object.entries(found).some(([key, message]) => message && key !== "form")) {
      window.requestAnimationFrame(() => errorSummaryRef.current?.focus());
    }
  };

  const finishRegistration = async (resolvedPosition = addressPosition) => {
    const appRole = isWorker ? "bee" : "tasker";
    let data: { user: typeof user; session: unknown };
    let error: { message: string } | null = null;
    if (isGoogleSignup && user) {
      data = { user, session: null };
    } else {
      const signup = await supabase.auth.signUp({
        email: form.email.trim(),
        password: form.password,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            first_name: form.firstName, last_name: form.lastName, app_role: appRole,
            birth_date: form.age,
            signup_details: {
              address: form.address, phone: normalizePhone(form.phone), gender: form.gender,
              latitude: resolvedPosition?.lat ?? null, longitude: resolvedPosition?.lng ?? null,
              marketing_consent: marketingConsent && marketingEligible, also_publisher: isWorker && alsoPublisher,
            },
          },
        },
      });
      data = signup.data;
      error = signup.error;
    }

    if (error) {
      // Do not query account existence after an auth failure.
      const { field, message } = signUpError(error.message);
      showErrors({ [field]: message });
      return;
    }

    if (data.user && !data.session && !isGoogleSignup) {
      toast.success(CHECK_EMAIL);
      navigate(ROUTES.login);
      return;
    }

    let pendingGuardian = false;
    if (data.user) {
      if (data.session || isGoogleSignup) {
        const { error: birthError } = await supabase.rpc("set_my_birth_date", { _birth_date: form.age });
        if (birthError) { showErrors({ form: "החשבון נוצר, אבל תאריך הלידה לא נשמר. יש לפנות לתמיכה." }); return; }
      }
      if (isGoogleSignup) {
        await supabase.auth.updateUser({
          data: {
            first_name: form.firstName, last_name: form.lastName, app_role: appRole,
          },
        });
        // The guardian flag is server-owned: this asks the server to record the role the
        // person picked and recompute whether a parent is still needed. The account's own
        // metadata can no longer carry it.
        await supabase.rpc("record_guardian_flow", { wants_publisher: appRole === "tasker" || alsoPublisher });
      }
      const { error: profileError } = await supabase.from("profiles").update({
        age,
        address: form.address || null,
        latitude: resolvedPosition?.lat ?? null,
        longitude: resolvedPosition?.lng ?? null,
        gender: (form.gender || "unspecified") as Gender,
        phone: normalizePhone(form.phone),
        marketing_consent: marketingConsent && marketingEligible,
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
        showErrors(selected.error.message === "role_age_restricted"
          ? { age: "החשבון נוצר, אבל הגיל מחוץ לטווח של התפקיד" }
          : { form: "החשבון נוצר, אבל לא הצלחנו להפעיל את התפקיד. כדאי לנסות שוב בעוד רגע" });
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

    // Email confirmation is currently off, so signUp returns a live session and
    // the user is already signed in. Branch on the session rather than assuming:
    // when confirmation is turned back on, this same code sends them to log in.
    // A paid plan picked before registering continues to the consent step and
    // the card page rather than dropping the customer on their home screen.
    const afterSignup = pendingGuardian ? ROUTES.guardianConsent : paidPlan && appRole === "tasker"
      ? `/pricing?plan=${planId}&checkout=1`
      : homePathFor(appRole);

    if (isGoogleSignup) {
      toast.success("ברוכים הבאים ל-BZB! 🐝");
      navigate(afterSignup, { replace: true });
      return;
    }

    if (data.session) {
      toast.success("ברוכים הבאים ל-BZB! 🐝");
      navigate(afterSignup, { replace: true });
      return;
    }

    toast.success(CHECK_EMAIL);
    navigate(ROUTES.login);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (submittingRef.current) return;

    const found = validate();
    showErrors(found);
    if (Object.values(found).some(Boolean)) return;

    submittingRef.current = true;
    setLoading(true);
    try {
      const resolvedPosition = await resolveAddressBeforeSubmit();
      await finishRegistration(resolvedPosition);
    } catch {
      showErrors({ form: signUpError(undefined).message });
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const fieldErrors = Object.entries(errors).filter(([key, message]) => message && key !== "form");
  const fieldClass = `mt-1 h-12 ${FIGMA_FIELD}`;

  return (
    <AuthLayout headerTitle={title}>
      <div className="flex flex-col gap-6">
        {!isGoogleSignup && <div>
          {/* Keyed by role: Google's button remembers the role it was set up with. */}
          <GoogleAuthButton key={urlRole ?? "any"} signup role={urlRole ?? undefined} />
          <div className="mt-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-border" />
            <span className="text-xs leading-[18px] text-muted-foreground">או באמצעות אימייל</span>
            <div className="h-px flex-1 bg-border" />
          </div>
        </div>}

        {/* noValidate: the browser's own check blocks submit and shows an English
            tooltip, which meant our Hebrew messages never ran. Validation is ours. */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
          {fieldErrors.length > 0 && (
            <div ref={errorSummaryRef} tabIndex={-1} role="alert" className="rounded-lg bg-[#FCEFEF] p-[14px] text-sm text-foreground focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-destructive">
              <p className="text-sm font-semibold leading-5 text-[#D93336]">יש פרטים שצריך להשלים או לתקן</p>
              <ul className="mt-2 space-y-1.5">
                {fieldErrors.map(([key, message]) => (
                  <li key={key} className="flex items-start gap-2">
                    <span aria-hidden="true" className="mt-0.5 text-destructive">●</span>
                    <a className="font-medium underline underline-offset-2" href={`#${key}`} onClick={(event) => { event.preventDefault(); document.getElementById(key)?.focus(); document.getElementById(key)?.scrollIntoView({ block: "center" }); }}>{message}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-sm leading-5 text-muted-foreground">כל השדות חובה, למעט אישור קבלת עדכונים.</p>

          <FormSection title="קצת עליך">
            <div>
              <Label htmlFor="age" className={FIGMA_LABEL}>תאריך לידה</Label>
              <div className="mt-1"><DateInput id="age" autoComplete="bday" min={EARLIEST_BIRTH_DATE} max={todayInIsrael()} value={form.age} onBlur={() => setAgeTouched(true)} onChange={(e) => { updateField("age", e.target.value); setAlsoPublisher(false); }} className={`h-12 ${FIGMA_FIELD}`} aria-invalid={!!ageError} aria-describedby={ageError ? "age-error" : "age-hint"} /></div>
              {ageError
                ? <FieldError id="age" message={ageError} />
                : <p id="age-hint" className={HINT}>{ageLimits
                  ? `${urlRole ? `ההרשמה ${ageRangeText(ageLimits[urlRole])}.` : "הגיל קובע אילו תפקידים פתוחים להרשמה."} לתיקון התאריך אחרי ההרשמה צריך לפנות לתמיכה.`
                  : ageLimitsFailed ? "טווח הגילים לא זמין. כדאי לרענן את המסך ולנסות שוב." : "טוענים את טווח הגילים..."}</p>}
              {otherRole && (
                <Link to={registerPath(otherRole.value)} replace onClick={() => setErrors((e) => ({ ...e, age: "" }))} className={`inline-flex min-h-11 items-center text-xs leading-[18px] ${FIGMA_LINK}`}>
                  בגיל הזה אפשר להירשם ל{otherRole.label}
                </Link>
              )}
            </div>
            {!urlRole && <div>
              <p id="role-label" className={FIGMA_LABEL}>איך להתחיל?</p>
              <RoleToggle className="mt-1" activeRole={chosenRole}
                onSelect={(role) => { setPickedRole(role); setErrors((e) => ({ ...e, role: "" })); }}
                choice={{ id: "role", labelledBy: "role-label", describedBy: errors.role ? "role-error" : "role-hint", isOpen: (role) => allowedRoles.includes(role) }} />
              {errors.role
                ? <FieldError id="role" message={errors.role} />
                : <p id="role-hint" className={HINT}>{
                  age === null || !ageLimits ? "הבחירה תיפתח אחרי הזנת תאריך הלידה."
                    : allowedRoles.length === START_ROLES.length ? "אפשר להוסיף את התפקיד השני בהמשך."
                    // With no open role the birth date's own message already lists both ranges.
                    : allowedRoles.length === 0 ? ""
                    : ageRules.filter((_, index) => !allowedRoles.includes(START_ROLES[index].value)).join(" ")}</p>}
            </div>}
            {age !== null && age < 18 && requestedRole && allowedRoles.includes(requestedRole) && (
              <p className="rounded-[8px] bg-secondary px-2.5 py-2 text-xs leading-[18px] text-foreground">מתחת לגיל 18 אפשר ליצור חשבון ולצפות במטלות. לפני הגשת מועמדות, פרסום מטלה או התכתבות בצ׳אט נדרש אישור הורה וצוות BZB.</p>
            )}
            {isWorker && allowedRoles.includes("tasker") && (
              <div className="flex min-h-11 items-center gap-2"><input id="also-publisher" type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={alsoPublisher} onChange={(event) => setAlsoPublisher(event.target.checked)} /><Label htmlFor="also-publisher" className="text-sm leading-5">ארצה גם להציע מטלות</Label></div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="firstName" className={FIGMA_LABEL}>שם פרטי</Label>
                <Input id="firstName" value={form.firstName} onChange={(e) => updateField("firstName", e.target.value)} placeholder="השם הפרטי שלך" autoComplete="given-name" className={fieldClass} aria-invalid={!!errors.firstName} aria-describedby={errors.firstName ? "firstName-error" : undefined} />
                <FieldError id="firstName" message={errors.firstName} />
              </div>
              <div>
                <Label htmlFor="lastName" className={FIGMA_LABEL}>שם משפחה</Label>
                <Input id="lastName" value={form.lastName} onChange={(e) => updateField("lastName", e.target.value)} placeholder="שם המשפחה שלך" autoComplete="family-name" className={fieldClass} aria-invalid={!!errors.lastName} aria-describedby={errors.lastName ? "lastName-error" : undefined} />
                <FieldError id="lastName" message={errors.lastName} />
              </div>
            </div>
            <div>
              <Label htmlFor="gender" className={FIGMA_LABEL}>מין</Label>
              {/* Asked at signup because Hebrew inflects every message the app
                  later sends. "מעדיפ/ה לא לציין" is a real answer — it reads in
                  the plural, the same as anyone we cannot identify. */}
              <div id="gender" tabIndex={-1} role="radiogroup" aria-label="מין" className="mt-1 grid grid-cols-3 gap-2">
                {GENDER_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={form.gender === option}
                    onClick={() => updateField("gender", option)}
                    className={chipClass(form.gender === option)}
                  >
                    {GENDER_LABEL[option]}
                  </button>
                ))}
              </div>
              {errors.gender && <FieldError id="gender" message={errors.gender} />}
            </div>
          </FormSection>

          <FormSection title="כתובת מגורים">
            <div>
              <Label htmlFor="address" className={FIGMA_LABEL}>כתובת</Label>
              <p id="address-hint" className={HINT}>הכתובת משמשת להצגת מטלות באזור שלך.</p>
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
                aria-describedby={errors.address ? "address-error" : "address-hint"}
              />
              {addressLoading && <p role="status" className={HINT}>מאתרים את הכתובת...</p>}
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

          <FormSection title="פרטי החשבון">
            <div>
              <Label htmlFor="email" className={FIGMA_LABEL}>כתובת אימייל</Label>
              <Input id="email" type="email" value={form.email} onChange={(e) => updateField("email", e.target.value)} placeholder="email@example.com" autoComplete="email" className={`${fieldClass} text-left`} dir="ltr" aria-invalid={!!errors.email} aria-describedby={errors.email ? "email-error" : undefined} />
              <FieldError id="email" message={errors.email} />
            </div>
            <div>
              <Label htmlFor="phone" className={FIGMA_LABEL}>טלפון</Label>
              <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onBlur={() => setPhoneTouched(true)} onChange={(e) => updateField("phone", e.target.value)} placeholder="050-000-0000" className={`${fieldClass} text-left`} dir="ltr" aria-invalid={!!(errors.phone || phoneLiveError)} aria-describedby={errors.phone || phoneLiveError ? "phone-error" : undefined} />
              <FieldError id="phone" message={errors.phone || phoneLiveError} />
              {phoneTaken && !errors.phone && !phoneLiveError && (
                <p className="mt-1.5 flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-500">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>המספר הזה כבר רשום במערכת. אפשר להמשיך, ואם זו טעות כדאי לתקן עכשיו.</span>
                </p>
              )}
            </div>
            {!isGoogleSignup && <div>
              <Label htmlFor="password" className={FIGMA_LABEL}>סיסמה</Label>
              <PasswordInput
                id="password"
                value={form.password}
                onChange={(e) => updateField("password", e.target.value)}
                autoComplete="new-password"
                placeholder="בחירת סיסמה"
                className={fieldClass}
                aria-invalid={!!errors.password}
                aria-describedby={errors.password ? "password-error" : "password-hint"}
              />
              <PasswordStrength password={form.password} />
              {errors.password
                ? <FieldError id="password" message={errors.password} />
                : !form.password && <p id="password-hint" className={HINT}>{passwordRequirementsMessage}</p>}
            </div>}
          </FormSection>

          <div className={`flex flex-col gap-3 ${FIGMA_CARD}`}>
            <div>
              <div className="flex items-center gap-2">
                <input type="checkbox" id="terms" checked={agreed} onChange={(event) => { setAgreed(event.target.checked); setErrors((e) => ({ ...e, terms: "" })); }} className="h-5 w-5 shrink-0 accent-primary" aria-invalid={!!errors.terms} aria-describedby={errors.terms ? "terms-error" : undefined} />
                <Label htmlFor="terms" className="cursor-pointer text-sm leading-5 text-foreground">
                  אישור{" "}
                  <Link to="/terms" className={FIGMA_LINK} target="_blank">תנאי השימוש</Link>
                  {" "}ו
                  <Link to="/privacy" className={FIGMA_LINK} target="_blank">מדיניות הפרטיות</Link>
                </Label>
              </div>
              <FieldError id="terms" message={errors.terms} />
            </div>

            {marketingEligible && <div className="flex items-center gap-2">
              <input type="checkbox" id="marketing" checked={marketingConsent} onChange={(event) => setMarketingConsent(event.target.checked)} className="h-5 w-5 shrink-0 accent-primary" />
              <Label htmlFor="marketing" className="cursor-pointer text-sm leading-5 text-foreground">
                אני {say(formFor(form.gender), RECIPIENT.agree)} לקבל עדכונים, הצעות ודברי פרסומת מ-BZB בדוא"ל, SMS והודעות פוש (רשות)
              </Label>
            </div>}
          </div>

          <div className="flex flex-col gap-3">
            {errors.form && <p id="form-error" role="alert" className="text-sm font-medium leading-5 text-destructive">{errors.form}</p>}
            <Button type="submit" disabled={loading || !ageLimits} aria-busy={loading} aria-describedby={errors.form ? "form-error" : undefined} className={`w-full ${FIGMA_PRIMARY_BUTTON}`}>
              {loading ? "יוצרים חשבון..." : paidPlan ? "אישור והמשך לתשלום" : "יצירת חשבון"}
            </Button>
            <p className="flex items-center justify-center gap-1 text-[13px] leading-[18px] text-muted-foreground">
              כבר יש לך חשבון?
              <Link to={ROUTES.login} className={`inline-flex min-h-11 items-center px-1 ${FIGMA_LINK}`}>להתחברות</Link>
            </p>
          </div>
        </form>
      </div>
    </AuthLayout>
  );
};

export default Register;
