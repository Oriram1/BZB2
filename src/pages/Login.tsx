import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { supabase } from "@/integrations/supabase/client";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import AuthLayout from "@/components/AuthLayout";
import { logUserActivity } from "@/lib/activityLog";
import { useAuth } from "@/contexts/AuthContext";
import { ROUTES } from "@/lib/routes";
import { FIGMA_CARD, FIGMA_FIELD, FIGMA_LABEL, FIGMA_LINK, FIGMA_PRIMARY_BUTTON } from "@/lib/figmaField";
import { loginErrorMessage, resetRequestErrorMessage } from "@/lib/authErrors";
import { isValidEmail } from "@/lib/format";

type LoginErrors = { email?: string; password?: string; form?: string };

const emailProblem = (email: string) =>
  !email.trim() ? "חסרה כתובת אימייל" : isValidEmail(email) ? undefined : "כתובת האימייל לא נראית תקינה. לדוגמה: name@example.com";

const errorClass = "mt-1 text-xs font-medium leading-[18px] text-destructive";

const Login = () => {
  const navigate = useNavigate();
  const location = useLocation();
  // Only same-site paths: a crafted state must not turn login into an open redirect.
  const from = (location.state as { from?: unknown } | null)?.from;
  const cameFrom = typeof from === "string" && /^\/(?!\/)/.test(from) ? from : null;
  // With nowhere specific to return to, the front door shows the logo and
  // sends each role to its own home.
  const returnTo = cameFrom ?? ROUTES.home;
  const { user, roles, loading: authLoading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  // WCAG 3.3.1: errors stay next to their field instead of passing by in a toast.
  const [errors, setErrors] = useState<LoginErrors>({});

  useEffect(() => {
    if (!authLoading && user) {
      navigate(returnTo === ROUTES.home && user.user_metadata.requested_guardian_flow === true && !roles.includes("tasker")
        ? ROUTES.guardianConsent : returnTo, { replace: true });
    }
  }, [authLoading, navigate, user, roles, returnTo]);

  const showErrors = (found: LoginErrors) => {
    setErrors(found);
    const field = found.email ? "email" : found.password ? "password" : null;
    if (field) document.getElementById(field)?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setResetSent(false);
    const found: LoginErrors = { email: emailProblem(email), password: password ? undefined : "חסרה סיסמה" };
    showErrors(found);
    if (found.email || found.password) return;
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setLoading(false);
      setErrors({ form: loginErrorMessage(error.message) });
      return;
    }
    const { data: signedIn } = await supabase.auth.getUser();
    logUserActivity(signedIn.user?.id, "login", { details: { method: "password" } });
    // No success toast: landing on the tasks screen already says it worked,
    // and the toast covered the top of that screen on a phone.
    navigate(returnTo);
  };

  const handleForgotPassword = async () => {
    if (forgotLoading) return;
    setResetSent(false);
    const problem = emailProblem(email);
    showErrors({ email: problem });
    if (problem) return;
    setForgotLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setForgotLoading(false);
    if (error) setErrors({ email: resetRequestErrorMessage(error.message) });
    else setResetSent(true);
  };

  return (
    <AuthLayout width="max-w-[420px]" headerTitle="התחברות" title="טוב לראות אותך שוב!" subtitle="התחברות לחשבון שלך ב־BZB">
      <div className={FIGMA_CARD}>
        {cameFrom && (
          <p className="mb-4 rounded-[8px] bg-secondary px-2.5 py-2 text-xs leading-[18px] text-foreground">
            כדי להמשיך צריך להתחבר. אם עדיין אין לך חשבון, אפשר להירשם בקישור שלמטה.
          </p>
        )}

        <GoogleAuthButton />

        <div className="my-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs leading-[18px] text-muted-foreground">או באמצעות אימייל</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        {/* noValidate: the browser's own check shows an English tooltip and hides our Hebrew messages. */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div>
            <Label htmlFor="email" className={FIGMA_LABEL}>כתובת אימייל</Label>
            <Input id="email" name="email" type="email" autoComplete="email" value={email}
              onChange={(e) => { setEmail(e.target.value); setErrors(({ password: kept }) => ({ password: kept })); }}
              placeholder="email@example.com" className={`mt-1 h-12 text-left ${FIGMA_FIELD}`} dir="ltr" required
              aria-invalid={!!(errors.email || errors.form)} aria-describedby={errors.email ? "email-error" : errors.form ? "login-error" : undefined} />
            {errors.email && <p id="email-error" role="alert" className={errorClass}>{errors.email}</p>}
          </div>
          <div>
            <Label htmlFor="password" className={FIGMA_LABEL}>סיסמה</Label>
            <PasswordInput id="password" name="password" value={password}
              onChange={(e) => { setPassword(e.target.value); setErrors(({ email: kept }) => ({ email: kept })); }}
              autoComplete="current-password" placeholder="הקלדת סיסמה" className={`mt-1 h-12 ${FIGMA_FIELD}`} required
              aria-invalid={!!(errors.password || errors.form)} aria-describedby={errors.password ? "password-error" : errors.form ? "login-error" : undefined} />
            {errors.password && <p id="password-error" role="alert" className={errorClass}>{errors.password}</p>}
            {errors.form && <p id="login-error" role="alert" className={errorClass}>{errors.form}</p>}
            {/* The link keeps a 44px touch area; the negative margins take it out of the visible gaps. */}
            <button type="button" onClick={handleForgotPassword} disabled={forgotLoading} className={`-mb-3.5 -mt-1 flex min-h-11 items-center text-xs leading-4 disabled:opacity-50 ${FIGMA_LINK}`}>
              {forgotLoading ? "שולחים..." : "שכחתי סיסמה"}
            </button>
          </div>

          {resetSent && (
            <p role="status" className="rounded-[8px] bg-secondary px-2.5 py-2 text-xs leading-[18px] text-foreground">
              אם יש חשבון עם הכתובת הזו, נשלח אליה קישור לבחירת סיסמה חדשה. כדאי לבדוק גם בתיקיית הספאם.
            </p>
          )}

          <Button type="submit" disabled={loading} aria-busy={loading} className={`w-full ${FIGMA_PRIMARY_BUTTON}`}>
            {loading ? "מתחברים..." : "התחברות"}
          </Button>

          <p className="-my-2 flex items-center justify-center gap-1 text-[13px] leading-[18px] text-muted-foreground">
            אין לך חשבון?
            <Link to={ROUTES.createAccount} className={`inline-flex min-h-11 items-center px-1 ${FIGMA_LINK}`}>להרשמה</Link>
          </p>
        </form>
      </div>
    </AuthLayout>
  );
};

export default Login;
