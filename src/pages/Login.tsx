import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import figmaBee from "@/assets/assistant/figma-bee.png";
import { toast } from "sonner";
import { PasswordInput } from "@/components/ui/password-input";
import { supabase } from "@/integrations/supabase/client";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { logUserActivity } from "@/lib/activityLog";
import { useAuth } from "@/contexts/AuthContext";
import { ROUTES } from "@/lib/routes";
import { loginErrorMessage, resetRequestErrorMessage } from "@/lib/authErrors";

const Login = () => {
  const navigate = useNavigate();
  const location = useLocation();
  // Only same-site paths: a crafted state must not turn login into an open redirect.
  const from = (location.state as { from?: unknown } | null)?.from;
  // With nowhere specific to return to, the front door shows the logo and
  // sends each role to its own home.
  const returnTo = typeof from === "string" && /^\/(?!\/)/.test(from) ? from : ROUTES.home;
  const { user, roles, loading: authLoading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  // WCAG 3.3.1: a toast alone leaves the fields looking valid. Keeping the
  // error in state lets the inputs report themselves as invalid and lets the
  // message be tied to them with aria-describedby.
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && user) {
      navigate(returnTo === ROUTES.home && user.user_metadata.requested_guardian_flow === true && !roles.includes("tasker")
        ? ROUTES.guardianConsent : returnTo, { replace: true });
    }
  }, [authLoading, navigate, user, roles, returnTo]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFormError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      const message = loginErrorMessage(error.message);
      setFormError(message);
      toast.error(message);
    } else {
      const { data: signedIn } = await supabase.auth.getUser();
      logUserActivity(signedIn.user?.id, "login", { details: { method: "password" } });
      // No success toast: landing on the tasks screen already says it worked,
      // and the toast covered the top of that screen on a phone.
      navigate(returnTo);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) {
      toast.error("אנא הזינו את כתובת האימייל שלכם");
      return;
    }
    setForgotLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setForgotLoading(false);
    if (error) {
      toast.error(resetRequestErrorMessage(error.message));
    } else {
      toast.success("קישור לאיפוס סיסמה נשלח לאימייל שלכם 📧");
    }
  };

  return (
    <div className="figma relative min-h-screen overflow-hidden bg-background px-4 pt-6 pb-6 md:flex md:items-center md:justify-center" dir="rtl">
      <div className="figma-honeycomb pointer-events-none fixed inset-x-0 bottom-0 h-[min(542px,65vh)]" aria-hidden="true" />

      <div className="relative z-10 mx-auto w-full max-w-[420px] rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-5 shadow-[0_1px_8px_rgba(0,0,0,0.06)]">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <Link to="/" aria-label="לדף הבית">
            <img src={figmaBee} alt="" aria-hidden="true" className="size-16 object-contain" />
          </Link>
          <h1 className="text-[22px] font-semibold leading-6 text-foreground">כניסה</h1>
          <p className="text-[13px] leading-[18px] text-[#565658]/65">טוב לראות אותך שוב</p>
        </div>

        <GoogleAuthButton />

        <div className="flex items-center gap-3 my-5">
          <div className="flex-1 h-px bg-[#E9E9EB]" />
          <span className="text-xs leading-[18px] text-[#565658]/65">או עם אימייל</span>
          <div className="flex-1 h-px bg-[#E9E9EB]" />
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <Label htmlFor="email" className="text-[13px] leading-[18px]">אימייל</Label>
            <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@example.com" className="mt-1 h-12 rounded-lg border-[1.2px]" dir="ltr" required aria-invalid={!!formError} aria-describedby={formError ? "login-error" : undefined} />
          </div>
          <div>
            <Label htmlFor="password" className="text-[13px] leading-[18px]">סיסמה</Label>
            <PasswordInput id="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className="mt-1 h-12 rounded-lg border-[1.2px]" required aria-invalid={!!formError} aria-describedby={formError ? "login-error" : undefined} />
          </div>

          {formError && (
            <p id="login-error" role="alert" className="text-sm font-medium text-destructive">
              {formError}
            </p>
          )}

          <div className="flex justify-start">
            <button type="button" onClick={handleForgotPassword} disabled={forgotLoading} className="inline-flex min-h-11 items-center rounded px-2 text-xs leading-4 text-primary font-medium hover:underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              {forgotLoading ? "שולחים..." : "שכחתם סיסמה?"}
            </button>
          </div>

          <Button type="submit" disabled={loading} className="mt-2 h-12 w-full rounded-full border-none bg-primary text-sm font-medium leading-5 text-primary-foreground hover:bg-primary/90">
            {loading ? "מתחבר..." : "כניסה"}
          </Button>

          <p className="mt-2 text-center text-[13px] leading-[18px] text-[#565658]">
            עדיין לא רשומים?{" "}
            <Link to={ROUTES.auth} className="font-medium text-primary">
              הירשמו עכשיו
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
};

export default Login;
