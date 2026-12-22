import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { toast } from "sonner";
import figmaBeeFront from "@/assets/assistant/figma-bee-front.svg";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { roleSwitchQuestion, useRoleSwitch } from "@/hooks/useRoleSwitch";
import { supabase } from "@/integrations/supabase/client";
import { ageOnDate } from "@/lib/birthDate";
import { MAX_AGE } from "@/lib/format";
import { ageRangeText, useRoleAgeLimits } from "@/lib/roleAgeLimits";
import type { AppRole } from "@/lib/routes";

/** Today as YYYY-MM-DD in Israel: the latest date a birth date may be. */
const todayInIsrael = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });

/**
 * The "Account already registered popup" frames: a signed-in account adds its
 * second role. Mount it to open it. The birth-date and age checks appear inside
 * only for accounts that need them.
 */
export function AddRoleDialog({ current, target, onCancel, onDone }: {
  current: string;
  target: Extract<AppRole, "bee" | "tasker">;
  onCancel: () => void;
  /** The role was added, or the person was taken to another screen to finish. */
  onDone?: () => void;
}) {
  const toPublisher = target === "tasker";
  const { switching, switchTo } = useRoleSwitch();
  const { data: ageLimits, isError: ageLimitsFailed } = useRoleAgeLimits();
  const limit = ageLimitsFailed ? undefined : ageLimits?.[target];
  const rangeHint = limit ? `ההרשמה ${ageRangeText(limit)}` : "טווח הגילים לא זמין כרגע";
  const [birthDate, setBirthDate] = useState("");
  const [hasBirthDate, setHasBirthDate] = useState<boolean | null>(null);
  const [ageEligible, setAgeEligible] = useState<boolean | null>(null);
  const [ageCheckFailed, setAgeCheckFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("my_guardian_status").then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data) { setAgeCheckFailed(true); return; }
      setAgeCheckFailed(false);
      setHasBirthDate(data.has_birth_date);
      setAgeEligible(target === "tasker" ? data.eligible : data.bee_eligible);
    });
    return () => { cancelled = true; };
  }, [target]);

  // A minor is sent to the guardian screen instead of getting the role here.
  const { pathname } = useLocation();
  const openedAt = useRef(pathname);
  useEffect(() => {
    if (pathname !== openedAt.current) onDone?.();
  }, [pathname, onDone]);

  const addRole = async () => {
    if (hasBirthDate === false) {
      if (!birthDate) { toast.error("חסר תאריך לידה"); return; }
      const age = ageOnDate(birthDate, todayInIsrael());
      if (age === null || !limit || age < limit.min_age || age > (limit.max_age ?? MAX_AGE)) { toast.error(rangeHint); return; }
      const { error } = await supabase.rpc("set_my_birth_date", { _birth_date: birthDate });
      if (error) { toast.error(error.message.includes("birth_date_already_set") ? "תאריך הלידה שונה מזה שנשמר. לתיקון יש לפנות לתמיכה." : "לא הצלחנו לשמור את תאריך הלידה"); return; }
    }
    if (await switchTo(target)) onDone?.();
  };

  return (
    <AlertDialog open onOpenChange={(open) => { if (!open && !switching) onCancel(); }}>
      {/* Centred in the space under the 68px header, as drawn. */}
      <AlertDialogContent
        overlayClassName="bg-black/45 backdrop-blur-[4px]"
        className="figma flex max-h-[calc(100dvh-5.5rem)] w-[calc(100%-2rem)] max-w-[358px] flex-col items-center gap-6 overflow-y-auto rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card px-[14px] py-6 text-center shadow-card max-sm:top-[calc(50%+34px)] sm:w-full"
      >
        <div className="flex w-full flex-col items-center gap-[14px]">
          <img src={figmaBeeFront} alt="" aria-hidden="true" className="size-[71px]" />
          <div className="flex min-h-[90px] w-full max-w-[301px] flex-col items-center justify-center gap-[10px]">
            <AlertDialogTitle className="text-xl font-semibold leading-6 text-[#151515]">{toPublisher ? "להרשם גם כמציע?" : "החשבון כבר רשום"}</AlertDialogTitle>
            <AlertDialogDescription className={toPublisher ? "sr-only" : "flex min-h-[53px] items-center text-[13px] leading-[18px] text-[#151515]/[.52]"}>
              {roleSwitchQuestion(current, target)}
            </AlertDialogDescription>
          </div>
          {ageCheckFailed && <p role="alert" className="text-sm text-destructive">לא הצלחנו לבדוק את תאריך הלידה. יש לרענן ולנסות שוב.</p>}
          {hasBirthDate && ageEligible === false && <p role="alert" className="text-sm text-destructive">הגיל השמור בחשבון מחוץ לטווח המותר לתפקיד. {rangeHint}. לתיקון תאריך הלידה יש לפנות לתמיכה.</p>}
          {hasBirthDate === false && <div className="w-full text-start">
            <Label htmlFor="additional-birth-date" className="text-[13px] font-semibold leading-6 text-[#151515]">תאריך לידה (יום / חודש / שנה)</Label>
            <Input id="additional-birth-date" type="date" dir="ltr" min="1900-01-01" max={todayInIsrael()} value={birthDate} onChange={(event) => setBirthDate(event.target.value)} className="h-12 rounded-[8px] border-[#F0EFF5] bg-card" />
            <p className="mt-1 text-xs text-muted-foreground">תאריך הלידה עוד לא נשמר בחשבון. לתיקון תאריך שנשמר יש לפנות לתמיכה.</p>
          </div>}
        </div>
        <div className="grid w-full grid-cols-2 gap-2">
          <Button
            type="button"
            className="h-12 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            disabled={switching || hasBirthDate === null || (hasBirthDate && ageEligible === false)}
            onClick={() => void addRole()}
          >
            {switching ? "מעדכנים..." : "הוספת תפקיד"}
          </Button>
          <Button type="button" variant="outline" className="h-12 rounded-full border-primary bg-card px-5 text-sm font-medium text-primary hover:bg-primary-soft hover:text-primary" disabled={switching} onClick={onCancel}>
            {toPublisher ? "חזרה" : "ביטול"}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
