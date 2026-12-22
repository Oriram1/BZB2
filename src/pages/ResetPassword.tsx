import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import AuthLayout from "@/components/AuthLayout";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { isStrongPassword, passwordRequirementsMessage } from "@/lib/password";
import { PasswordStrength } from "@/components/PasswordStrength";
import { ROUTES } from "@/lib/routes";
import { FIGMA_CARD, FIGMA_FIELD, FIGMA_LABEL, FIGMA_PRIMARY_BUTTON, FIGMA_SECONDARY_BUTTON } from "@/lib/figmaField";
import { newPasswordErrorMessage } from "@/lib/authErrors";

const errorClass = "mt-1 text-xs font-medium leading-[18px] text-destructive";

const ResetPassword = () => {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  // WCAG 3.3.1/3.3.3: errors stay next to their field.
  const [errors, setErrors] = useState<{ password?: string; confirmPassword?: string }>({});
  // null until the link in the address has been checked, so the form does not flash the wrong state.
  const [sessionReady, setSessionReady] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;

    const checkSession = async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      setSessionReady(Boolean(data.session));
    };

    void checkSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setSessionReady(Boolean(session));
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const showError = (field: "password" | "confirmPassword", message: string) => {
    setErrors({ [field]: message });
    document.getElementById(field)?.focus();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrors({});

    if (!isStrongPassword(password)) {
      showError("password", passwordRequirementsMessage);
      return;
    }

    if (password !== confirmPassword) {
      showError("confirmPassword", "שתי הסיסמאות לא תואמות");
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);

    if (error) {
      showError("password", newPasswordErrorMessage(error.message));
      return;
    }

    toast.success("הסיסמה עודכנה בהצלחה");
    navigate(ROUTES.login, { replace: true });
  };

  return (
    <AuthLayout width="max-w-[420px]" headerTitle="איפוס סיסמה" title="בחירת סיסמה חדשה">
      <div className={FIGMA_CARD}>
        {sessionReady === null ? (
          <p role="status" className="py-3 text-center text-sm leading-5 text-muted-foreground">בודקים את הקישור...</p>
        ) : !sessionReady ? (
          <div className="flex flex-col gap-4 text-center">
            <p className="text-sm leading-5 text-muted-foreground">
              כדי לבחור סיסמה חדשה צריך לפתוח את הקישור שנשלח לאימייל. אם הקישור לא עובד או שפג תוקפו, אפשר לבקש קישור חדש במסך ההתחברות.
            </p>
            <Button variant="outline" className={FIGMA_SECONDARY_BUTTON} asChild>
              <Link to={ROUTES.login}>חזרה למסך ההתחברות</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div>
              <Label htmlFor="password" className={FIGMA_LABEL}>סיסמה חדשה</Label>
              <PasswordInput
                id="password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setErrors({}); }}
                autoComplete="new-password"
                placeholder="הקלדת סיסמה חדשה"
                className={`mt-1 h-12 ${FIGMA_FIELD}`}
                aria-invalid={!!errors.password}
                aria-describedby={errors.password ? "password-error" : "password-hint"}
              />
              <PasswordStrength password={password} />
              {errors.password
                ? <p id="password-error" role="alert" className={errorClass}>{errors.password}</p>
                : !password && <p id="password-hint" className="mt-1 text-xs leading-[18px] text-muted-foreground">{passwordRequirementsMessage}</p>}
            </div>

            <div>
              <Label htmlFor="confirmPassword" className={FIGMA_LABEL}>אימות סיסמה</Label>
              <PasswordInput
                id="confirmPassword"
                value={confirmPassword}
                onChange={(e) => { setConfirmPassword(e.target.value); setErrors({}); }}
                autoComplete="new-password"
                placeholder="הקלדת הסיסמה שוב"
                className={`mt-1 h-12 ${FIGMA_FIELD}`}
                aria-invalid={!!errors.confirmPassword}
                aria-describedby={errors.confirmPassword ? "confirmPassword-error" : undefined}
              />
              {errors.confirmPassword && (
                <p id="confirmPassword-error" role="alert" className={errorClass}>{errors.confirmPassword}</p>
              )}
            </div>

            <Button type="submit" disabled={loading} aria-busy={loading} className={`w-full ${FIGMA_PRIMARY_BUTTON}`}>
              {loading ? "שומרים..." : "שמירת סיסמה חדשה"}
            </Button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
};

export default ResetPassword;
