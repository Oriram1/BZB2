import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { formatNis } from "@/lib/format";

type Outcome = { paid: number; refundable: boolean };

/**
 * Before deleting or cancelling a task, says what happens to its publication
 * fee: returned when no worker took the task, kept once one did (the
 * publication service was given). Shows nothing when no fee was paid.
 */
export default function TaskFeeNotice({ taskId }: { taskId: string | null | undefined }) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    setOutcome(null);
    if (!taskId) return;
    let active = true;
    void supabase.rpc("task_fee_outcome", { _task_id: taskId }).then(({ data }) => {
      if (active && data) setOutcome(data as unknown as Outcome);
    });
    return () => {
      active = false;
    };
  }, [taskId]);

  if (!outcome || Number(outcome.paid) <= 0) return null;
  return (
    <p className="rounded-2xl bg-muted p-3 text-sm" role="note">
      {outcome.refundable
        ? `עמלת הפרסום (${formatNis(Number(outcome.paid))}) תוחזר לכרטיס, כי אף מבצע עוד לא לקח את המטלה.`
        : `עמלת הפרסום (${formatNis(Number(outcome.paid))}) לא מוחזרת, כי מבצע כבר לקח את המטלה ושירות הפרסום ניתן.`}
    </p>
  );
}
