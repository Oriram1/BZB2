import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { ageOnDate } from "@/lib/birthDate";
import { MAX_AGE } from "@/lib/format";
import { useRoleAgeLimits } from "@/lib/roleAgeLimits";
import { formFor, say } from "@shared/gender.ts";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { FIGMA_FIELD, FIGMA_LABEL } from "@/lib/figmaField";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/** Existing accounts that only declared adulthood must complete their birth date. */
export default function BirthDatePrompt() {
  const { user, roles, profile, loading, signOut } = useAuth();
  const [missingFor, setMissingFor] = useState<string | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const id = user?.id;
  // Mounted on every page, so the limits load only once the dialog is needed.
  const { data: limits } = useRoleAgeLimits(Boolean(id) && missingFor === id);
  const hasRole = roles.some((role) => role === "bee" || role === "tasker");

  useEffect(() => {
    if (!id || loading || !hasRole) return;
    let cancelled = false;
    void supabase.rpc("my_guardian_status").then(({ data, error: statusError }) => {
      if (cancelled) return;
      if (statusError || !data) { setStatusError(true); return; }
      setStatusError(false);
      setMissingFor(data.has_birth_date ? null : id);
    });
    return () => { cancelled = true; };
  }, [id, loading, hasRole]);

  const save = async () => {
    if (!limits) {
      setError("טווח הגילים לא זמין כרגע. יש לרענן את העמוד ולנסות שוב.");
      return;
    }
    const minAge = Math.min(limits.bee.min_age, limits.tasker.min_age);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
    const age = ageOnDate(date, today);
    if (age === null || age < minAge || age > MAX_AGE) {
      setError(`יש להזין תאריך לידה תקין. השימוש בחשבון הוא מגיל ${minAge}.`);
      return;
    }
    setSaving(true);
    const { error: saveError } = await supabase.rpc("set_my_birth_date", { _birth_date: date });
    setSaving(false);
    if (saveError) {
      setError(saveError.message.includes("birth_date_already_set") ? "תאריך הלידה שונה מזה שנשמר. לתיקון יש לפנות לתמיכה." : "לא הצלחנו לשמור את תאריך הלידה. יש לנסות שוב.");
      return;
    }
    setMissingFor(null);
    setError("");
  };

  return <Dialog open={Boolean(id && (missingFor === id || statusError))} onOpenChange={() => {}}>
    <DialogContent dir="rtl" overlayClassName="z-[10000]" className="figma z-[10001] w-[calc(100%-2rem)] max-w-[358px] gap-0 rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-5 max-sm:bottom-auto max-sm:top-1/2 max-sm:w-[calc(100%-2rem)] max-sm:-translate-y-1/2 max-sm:rounded-[10px] max-sm:pb-5 [&>span[aria-hidden=true]]:hidden [&>button:last-child]:hidden" onEscapeKeyDown={(event) => event.preventDefault()} onPointerDownOutside={(event) => event.preventDefault()}>
      <DialogTitle className="text-start text-lg font-semibold">{say(formFor(profile?.gender), { male: "השלם", female: "השלימי", plural: "השלימו" })} תאריך לידה</DialogTitle>
      <DialogDescription className="mt-3 text-start leading-relaxed">כדי להמשיך להשתמש בחשבון יש להזין תאריך לידה. לאחר השמירה ניתן לתקן אותו דרך התמיכה בלבד.</DialogDescription>
      {statusError && <p role="alert" className="text-sm text-destructive">לא הצלחנו לבדוק את תאריך הלידה. יש לרענן את העמוד ולנסות שוב.</p>}
      {!statusError && <><div className="mt-5"><Label htmlFor="required-birth-date" className={FIGMA_LABEL}>תאריך לידה</Label><DateInput id="required-birth-date" className={`h-12 ${FIGMA_FIELD}`} value={date} onChange={(event) => setDate(event.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? "required-birth-date-error" : undefined} /></div>
      {error && <p id="required-birth-date-error" role="alert" className="text-sm text-destructive">{error}</p>}
      <Button className="mt-5 h-12 w-full rounded-full" disabled={saving} onClick={() => void save()}>{saving ? "שומרים..." : "שמירת תאריך לידה"}</Button>
      </>}
      <Button className="mt-2 h-12 w-full rounded-full" variant="outline" disabled={saving} onClick={() => void signOut()}>התנתקות</Button>
    </DialogContent>
  </Dialog>;
}
