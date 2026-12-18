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
    return "אין חיבור לשרת. בדקו את החיבור לאינטרנט ונסו שוב";
  return null;
};

/** Sign in with email and password. */
export function loginErrorMessage(message: string | undefined): string {
  const m = lower(message);
  if (m.includes("invalid login credentials") || m.includes("invalid credentials"))
    return "האימייל או הסיסמה לא נכונים";
  if (m.includes("email not confirmed"))
    return "עוד לא אישרתם את כתובת האימייל. בדקו את תיבת הדואר ולחצו על הקישור";
  if (m.includes("user is banned") || m.includes("banned"))
    return "החשבון חסום. לפרטים יש לפנות לתמיכה";
  return commonAuthError(m) ?? "לא הצלחנו להתחבר. נסו שוב בעוד רגע";
}

/** Asking for a password-reset email. */
export function resetRequestErrorMessage(message: string | undefined): string {
  const m = lower(message);
  if (m.includes("invalid format") || m.includes("validate email") || m.includes("invalid email"))
    return "כתובת האימייל לא נראית תקינה";
  return commonAuthError(m) ?? "לא הצלחנו לשלוח קישור לאיפוס. נסו שוב בעוד רגע";
}

/** Saving a new password. */
export function newPasswordErrorMessage(message: string | undefined): string {
  const m = lower(message);
  if (m.includes("password") && (m.includes("same") || m.includes("different from the old")))
    return "הסיסמה החדשה זהה לסיסמה הקודמת. בחרו סיסמה אחרת";
  if (m.includes("weak") || m.includes("pwned") || m.includes("compromised") || m.includes("at least"))
    return "הסיסמה הזו אינה בטוחה מספיק. בחרו סיסמה ארוכה וייחודית יותר";
  if (m.includes("session") || m.includes("expired") || m.includes("not authenticated") || m.includes("jwt"))
    return "הקישור לאיפוס פג תוקף. בקשו קישור חדש ממסך ההתחברות";
  return commonAuthError(m) ?? "לא הצלחנו לעדכן את הסיסמה. נסו שוב בעוד רגע";
}
