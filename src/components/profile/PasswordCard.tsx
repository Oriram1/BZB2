import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { PasswordStrength } from "@/components/PasswordStrength";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { isStrongPassword, passwordRequirementsMessage } from "@/lib/password";

/**
 * Optional password. Someone who signed up with Google can add one here to
 * also sign in with email and password; until then Google is the only way in.
 */
export function PasswordCard() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const googleOnly = (user?.app_metadata?.providers as string[] | undefined)?.every((p) => p !== "email") ?? false;

  const close = () => { setOpen(false); setPassword(""); setConfirm(""); setError(""); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isStrongPassword(password)) return setError(passwordRequirementsMessage);
    if (password !== confirm) return setError("שתי הסיסמאות לא תואמות");
    setSaving(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (err) return setError(err.message);
    toast.success(googleOnly ? "הסיסמה נוספה. אפשר להתחבר גם עם מייל וסיסמה" : "הסיסמה עודכנה");
    close();
  };

  return (
    <Card className="border-border shadow-card">
      <CardContent className="p-4">
        {!open ? (
          /* As drawn: icon, title and one line of text at the start, the outlined pill at the end. */
          <div className="flex items-center gap-3">
            {/* The keypad of dots drawn in the design. */}
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" className="shrink-0 text-primary-ink" aria-hidden="true">
              {[4, 12, 20].flatMap((x) => [3, 9, 15].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />))}
              <circle cx="12" cy="21" r="1.6" />
            </svg>
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold text-foreground">{googleOnly ? "סיסמה (לא חובה)" : "שינוי סיסמה"}</p>
              <p className="text-sm text-muted-foreground">
                {googleOnly
                  ? "כרגע מתחברים רק עם גוגל. אפשר להוסיף סיסמה כדי להתחבר גם עם מייל."
                  : "אפשר לעדכן את הסיסמה להתחברות עם מייל."}
              </p>
            </div>
            <Button variant="outline" size="sm" className="shrink-0 rounded-full border-border bg-card px-4 font-medium text-muted-foreground hover:bg-muted" onClick={() => setOpen(true)}>
              {googleOnly ? "הוספת סיסמה" : "שינוי"}
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <Label htmlFor="new-password">סיסמה חדשה</Label>
              <PasswordInput id="new-password" value={password} autoComplete="new-password"
                onChange={(e) => { setPassword(e.target.value); setError(""); }} className="mt-1" />
              <PasswordStrength password={password} />
            </div>
            <div>
              <Label htmlFor="confirm-password">אימות סיסמה</Label>
              <PasswordInput id="confirm-password" value={confirm} autoComplete="new-password"
                onChange={(e) => { setConfirm(e.target.value); setError(""); }} className="mt-1" />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={saving}>{saving ? "שומר..." : "שמירה"}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={close}>ביטול</Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
