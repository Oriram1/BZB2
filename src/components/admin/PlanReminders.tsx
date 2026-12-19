import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

type PlanRow = { id: string; name: string; early_reminder_days: number | null; renewal_reminder_days: number };
type Draft = { early: string; final: string };

/**
 * How many days before a renewal each plan's reminders go out. A renewal is
 * charged only if its reminders went out in time (the early one at least 30
 * days before, the final one at least a day before); otherwise the
 * subscription ends uncharged. The database enforces the ranges.
 */
const PlanReminders = () => {
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("billing_plans")
      .select("id, name, early_reminder_days, renewal_reminder_days")
      .order("amount", { ascending: true });
    const rows = (data ?? []) as PlanRow[];
    setPlans(rows);
    setDrafts(Object.fromEntries(rows.map((row) => [row.id, {
      early: row.early_reminder_days?.toString() ?? "",
      final: row.renewal_reminder_days.toString(),
    }])));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (plan: PlanRow) => {
    const draft = drafts[plan.id];
    const early = draft.early.trim() === "" ? null : Number(draft.early);
    const final = Number(draft.final);
    setBusy(plan.id);
    const { error } = await supabase.rpc("admin_set_plan_reminders", {
      _plan_id: plan.id, _early_days: early, _final_days: final,
    });
    setBusy(null);
    if (error) {
      toast.error(error.message.includes("invalid_days")
        ? "תזכורת מוקדמת: 35 עד 60 יום או ריק. תזכורת אחרונה: 2 עד 30 יום, ופחות מהמוקדמת."
        : "השמירה נכשלה. נסו שוב");
      return;
    }
    toast.success(`ימי התזכורת של ${plan.name} נשמרו`);
    await load();
  };

  const setDraft = (id: string, patch: Partial<Draft>) =>
    setDrafts((current) => ({ ...current, [id]: { ...current[id], ...patch } }));

  return (
    <section className="space-y-4" aria-labelledby="plan-reminders-title">
      <div>
        <h2 id="plan-reminders-title" className="text-xl font-extrabold">תזכורות לפני חידוש</h2>
        <p className="text-sm text-muted-foreground">
          כמה ימים לפני החידוש נשלחת כל תזכורת. אם תזכורת לא נשלחה בזמן, המנוי לא מתחדש ולא מחויב.
          תזכורת מוקדמת חייבת לצאת לפחות 30 יום לפני החידוש, והאחרונה לפחות יום לפניו.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {plans.map((plan) => {
          const draft = drafts[plan.id] ?? { early: "", final: "" };
          return (
            <div key={plan.id} className="space-y-3 rounded-2xl border border-border bg-card p-5">
              <h3 className="text-lg font-extrabold">{plan.name}</h3>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor={`early-${plan.id}`}>תזכורת מוקדמת (ימים)</Label>
                  <Input id={`early-${plan.id}`} inputMode="numeric" placeholder="ללא" value={draft.early}
                    onChange={(e) => setDraft(plan.id, { early: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`final-${plan.id}`}>תזכורת אחרונה (ימים)</Label>
                  <Input id={`final-${plan.id}`} inputMode="numeric" value={draft.final}
                    onChange={(e) => setDraft(plan.id, { final: e.target.value })} />
                </div>
              </div>
              <Button onClick={() => void save(plan)} disabled={busy === plan.id} className="rounded-2xl font-bold">
                {busy === plan.id ? "שומרים…" : "שמירה"}
              </Button>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default PlanReminders;
