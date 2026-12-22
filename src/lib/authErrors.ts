/**
 * Supabase answers sign-in and password errors in English. These turn the
 * common ones into Hebrew; anything unknown gets a plain Hebrew fallback, so
 * an English server message never reaches the screen.
 */
const lower = (message: string | undefined) => (message ?? "").toLowerCase();

const commonAuthError = (m: string): string | null => {
  if (m.includes("rate limit") || m.includes("too many") || m.includes("for security purposes"))
    return "היו יותר מדי ניסיונות. כדאי לנסות שוב בעוד כמה דקות";
  if (m.includes("failed to fetch") || m.includes("network"))
    return "אין חיבור לשרת. כדאי לבדוק את האינטרנט ולנסות שוב";
  return null;
};

/** Sign in with email and password. */
export function loginErrorMessage(message: string | undefined): string {
  const m = lower(message);
  if (m.includes("invalid login credentials") || m.includes("invalid credentials"))
    return "האימייל או הסיסמה לא נכונים";
  if (m.includes("email not confirmed"))
    return "כתובת האימייל עוד לא אושרה. צריך ללחוץ על הקישור שנשלח לתיבת הדואר";
  if (m.includes("user is banned") || m.includes("banned"))
    return "החשבון חסום. לפרטים יש לפנות לתמיכה";
  return commonAuthError(m) ?? "ההתחברות לא הצליחה. כדאי לנסות שוב בעוד רגע";
}

/** Asking for a password-reset email. */
export function resetRequestErrorMessage(message: string | undefined): string {
  const m = lower(message);
  if (m.includes("invalid format") || m.includes("validate email") || m.includes("invalid email"))
    return "כתובת האימייל לא נראית תקינה";
  return commonAuthError(m) ?? "לא הצלחנו לשלוח קישור לאיפוס. כדאי לנסות שוב בעוד רגע";
}

/** Saving a new password. */
export function newPasswordErrorMessage(message: string | undefined): string {
  const m = lower(message);
  if (m.includes("password") && (m.includes("same") || m.includes("different from the old")))
    return "הסיסמה החדשה זהה לסיסמה הקודמת. צריך לבחור סיסמה אחרת";
  if (m.includes("weak") || m.includes("pwned") || m.includes("compromised") || m.includes("at least"))
    return "הסיסמה הזו אינה בטוחה מספיק. כדאי לבחור סיסמה ארוכה וייחודית יותר";
  if (m.includes("session") || m.includes("expired") || m.includes("not authenticated") || m.includes("jwt"))
    return "הקישור לאיפוס פג תוקף. אפשר לבקש קישור חדש במסך ההתחברות";
  return commonAuthError(m) ?? "לא הצלחנו לעדכן את הסיסמה. כדאי לנסות שוב בעוד רגע";
}

/** Creating an account. `field` is where the message belongs; "form" is the submit button. */
export function signUpError(message: string | undefined): { field: "email" | "password" | "form"; message: string } {
  const m = lower(message);
  // Never says whether the address exists; the same text covers a database refusal.
  if (m.includes("already registered") || m.includes("already been registered") || m.includes("database error saving new user"))
    return { field: "form", message: "לא ניתן ליצור חשבון עם הפרטים האלה. אם כבר יש לך חשבון, אפשר להתחבר או לאפס סיסמה" };
  if (m.includes("weak_password") || m.includes("compromised") || m.includes("pwned"))
    return { field: "password", message: "הסיסמה הזו אינה בטוחה לשימוש. כדאי לבחור סיסמה אחרת וייחודית" };
  if (m.includes("invalid format") || m.includes("validate email"))
    return { field: "email", message: "כתובת האימייל לא נראית תקינה" };
  if (m.includes("password") && m.includes("6"))
    return { field: "password", message: "הסיסמה קצרה מדי. צריך לפחות 6 תווים" };
  return { field: "form", message: commonAuthError(m) ?? "יצירת החשבון לא הושלמה. כדאי לנסות שוב בעוד רגע" };
}
