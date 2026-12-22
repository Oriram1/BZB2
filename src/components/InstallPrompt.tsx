import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import InstallStepsDialog from "@/components/InstallStepsDialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { FIGMA_PRIMARY_BUTTON, FIGMA_SECONDARY_BUTTON } from "@/lib/figmaField";
import { isIos, isStandalone } from "@/lib/push";
import { ROUTES } from "@/lib/routes";
import { readStorage, writeStorage } from "@/lib/storage";
import { supabase } from "@/integrations/supabase/client";

const FIRST_REMINDER_DAYS = 7;
const SECOND_REMINDER_DAYS = 30;
/** Resting screens only: elsewhere it would cover the page's own button or the chat box. */
const SCREENS: string[] = [ROUTES.tasks, ROUTES.myTasks, ROUTES.profile];

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type PromptPreference = {
  dismiss_count: number;
  next_prompt_at: string | null;
  permanently_dismissed: boolean;
  installed_at: string | null;
};

const fallbackKey = (userId: string) => `bzb.install-prompt:${userId}`;

const getFallbackPreference = (userId: string): PromptPreference | null => {
  try {
    const value = readStorage(fallbackKey(userId));
    return value ? JSON.parse(value) as PromptPreference : null;
  } catch {
    return null;
  }
};

const canShowPrompt = (preference: PromptPreference | null) => {
  if (!preference) return true;
  if (preference.installed_at || preference.permanently_dismissed) return false;
  return !preference.next_prompt_at || new Date(preference.next_prompt_at).getTime() <= Date.now();
};

/**
 * Nudges signed-in users to install the app.
 *
 * On iOS this is the only path to push notifications at all — Safari exposes
 * PushManager to home-screen installs only — and a site cannot install itself
 * there, so the button opens the manual steps instead.
 */
const InstallPrompt = () => {
  const { user } = useAuth();
  const location = useLocation();
  const isMobile = useIsMobile();
  const [deferred, setDeferred] = useState<InstallEvent | null>(null);
  const [preference, setPreference] = useState<PromptPreference | null>(null);
  const [eligible, setEligible] = useState(false);
  const [visible, setVisible] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const isEligibleScreen = SCREENS.includes(location.pathname);

  useEffect(() => {
    // Fires once per page load, so it is kept whichever screen the visit starts on.
    if (!isMobile || !user || isStandalone()) return;

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as InstallEvent);
    };

    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [isMobile, user]);

  useEffect(() => {
    if (!isMobile || !user || !isEligibleScreen || isStandalone()) {
      setEligible(false);
      setVisible(false);
      return;
    }

    let cancelled = false;
    void supabase
      .from("pwa_install_prompt_preferences")
      .select("dismiss_count, next_prompt_at, permanently_dismissed, installed_at")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        const resolved = error ? getFallbackPreference(user.id) : data;
        setPreference(resolved);
        setEligible(canShowPrompt(resolved));
      });

    return () => { cancelled = true; };
  }, [isEligibleScreen, isMobile, user]);

  useEffect(() => {
    setVisible(eligible && (isIos() || Boolean(deferred)));
  }, [deferred, eligible]);

  const dismiss = async () => {
    if (!user) return;
    const dismissCount = Math.min((preference?.dismiss_count ?? 0) + 1, 3);
    const permanentlyDismissed = dismissCount >= 3;
    const reminderDays = dismissCount === 1 ? FIRST_REMINDER_DAYS : SECOND_REMINDER_DAYS;
    const nextPromptAt = permanentlyDismissed
      ? null
      : new Date(Date.now() + reminderDays * 24 * 60 * 60 * 1000).toISOString();
    const nextPreference: PromptPreference = {
      dismiss_count: dismissCount,
      next_prompt_at: nextPromptAt,
      permanently_dismissed: permanentlyDismissed,
      installed_at: preference?.installed_at ?? null,
    };

    writeStorage(fallbackKey(user.id), JSON.stringify(nextPreference));
    setPreference(nextPreference);
    setEligible(false);
    setVisible(false);
    await supabase.from("pwa_install_prompt_preferences").upsert({
      user_id: user.id,
      ...nextPreference,
    });
  };

  const install = async () => {
    if (!deferred || !user) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    setDeferred(null);
    setVisible(false);
    if (choice.outcome !== "accepted") return;

    const installedAt = new Date().toISOString();
    await supabase.from("pwa_install_prompt_preferences").upsert({
      user_id: user.id,
      dismiss_count: preference?.dismiss_count ?? 0,
      next_prompt_at: null,
      permanently_dismissed: false,
      installed_at: installedAt,
    });
  };

  if (!isMobile || !user || !isEligibleScreen || !visible) return null;

  return (
    <>
      <section
        dir="rtl"
        aria-label="התקנת BZB"
        className="figma fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-[358px] animate-slide-up rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-[14px] shadow-[0_8px_28px_rgba(21,21,21,0.16)] motion-reduce:animate-none"
      >
        <div className="flex items-center gap-3">
          <img src="/icon-192.png" alt="" aria-hidden="true" className="size-12 shrink-0 rounded-[11px]" />
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold leading-6 text-[#151515]">BZB גם במסך הבית</p>
            <p className="text-sm leading-5 text-muted-foreground">התראות על הודעות ומטלות, וכניסה בלחיצה.</p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button type="button" className={`${FIGMA_PRIMARY_BUTTON} h-11`} onClick={() => { if (isIos()) setStepsOpen(true); else void install(); }}>
            {isIos() ? "איך מוסיפים?" : "התקנה"}
          </Button>
          <Button type="button" variant="outline" className={`${FIGMA_SECONDARY_BUTTON} h-11`} onClick={() => { void dismiss(); }}>לא עכשיו</Button>
        </div>
      </section>
      <InstallStepsDialog open={stepsOpen} onOpenChange={setStepsOpen} onDone={() => { setStepsOpen(false); void dismiss(); }} />
    </>
  );
};

export default InstallPrompt;
