import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { mapDbError } from "@/lib/errors";
import { invalidateTaskFees } from "@/lib/taskFees";

type ChargesState = { charges_enabled: boolean; charges_paused_at: string | null };

const pausedSince = (value: string | null) =>
  value ? new Date(value).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }) : null;

/**
 * The site-wide switch for every charge: task fees, insurance, new subscriptions
 * and renewals. The server enforces it; this only flips it.
 */
const ChargesSwitch = () => {
  const [state, setState] = useState<ChargesState | null>(null);
  const [confirm, setConfirm] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_get_task_fees");
    if (error || !data) {
      toast.error("לא הצלחנו לטעון את מצב החיובים");
      return;
    }
    const raw = data as unknown as Partial<ChargesState>;
    setState({ charges_enabled: raw.charges_enabled !== false, charges_paused_at: raw.charges_paused_at ?? null });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const apply = async (enabled: boolean) => {
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_set_charges_enabled", { _enabled: enabled });
    setBusy(false);
    setConfirm(null);
    if (error) {
      toast.error(mapDbError(error, {}, "השמירה נכשלה. נסו שוב"));
      return;
    }
    const moved = Number((data as { subscriptions_moved?: number } | null)?.subscriptions_moved ?? 0);
    toast.success(enabled
      ? `החיובים באתר חודשו${moved > 0 ? `. תקופת ${moved} מנויים נדחתה באורך ההשהיה` : ""}`
      : "החיובים באתר הושהו. מעכשיו לא נגבה כסף על שום דבר");
    invalidateTaskFees();
    await load();
  };

  if (!state) return <p className="text-sm text-muted-foreground">טוען…</p>;

  const since = pausedSince(state.charges_paused_at);

  return (
    <section aria-labelledby="charges-switch-title">
      <div className="rounded-2xl border border-border bg-card p-5 flex items-start justify-between gap-4">
        <div className="space-y-1">
          <label id="charges-switch-title" htmlFor="charges-enabled" className="text-lg font-extrabold cursor-pointer">
            חיובים באתר
          </label>
          <p className="text-xs text-muted-foreground">
            כשכבוי, לא נגבה כסף על שום דבר: פרסום מטלה חינם (ועדיין עובר אישור מנהל), ביטוח לא מוצע, אין רכישת מנוי
            חדש ואין חידוש מנויים. מנויים קיימים ממשיכים ליהנות מהמנוי. כשמדליקים שוב, סוף התקופה של כל מנוי נדחה באורך
            ההשהיה, כך שאף אחד לא מחויב עליה.
          </p>
          {!state.charges_enabled && (
            <p className="text-sm font-bold text-destructive">
              החיובים מושהים{since ? ` מאז ${since}` : ""}
            </p>
          )}
        </div>
        <Switch
          id="charges-enabled"
          checked={state.charges_enabled}
          disabled={busy}
          onCheckedChange={(value) => setConfirm(value)}
        />
      </div>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && !busy && setConfirm(null)}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm ? "לחדש את החיובים באתר?" : "להשהות את כל החיובים באתר?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm
                ? "מרגע זה פרסום מטלות, ביטוח ומנויים יחויבו שוב. סוף התקופה של כל מנוי פעיל יידחה באורך ההשהיה."
                : "מרגע זה לא נגבה כסף: פרסום מטלות חינם, ביטוח לא מוצע, רכישת מנוי וחידושים נעצרים. מטלות עדיין עוברות אישור מנהל."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>חזרה</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                if (confirm !== null) void apply(confirm);
              }}
            >
              {confirm ? "לחדש חיובים" : "להשהות חיובים"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};

export default ChargesSwitch;
