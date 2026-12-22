import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { logUserActivity } from "@/lib/activityLog";
import type { AppRole } from "@/lib/routes";

/** Moves the signed-in account to another role. Shows the error itself and returns false when it fails. */
export async function switchMyRole(target: AppRole, userId?: string, onGuardianRequired?: () => void): Promise<boolean> {
  const { error } = await supabase.rpc("switch_my_role", { target_role: target });
  if (error) {
    if (error.message === "guardian_consent_required" && onGuardianRequired) onGuardianRequired();
    else if (error.message === "birth_date_required") toast.error("יש להשלים תאריך לידה לפני החלפת תפקיד");
    else if (error.message === "role_age_restricted") toast.error("הגיל מחוץ לטווח לתפקיד או שחסר תאריך לידה");
    else toast.error("לא ניתן להחליף תפקיד כרגע");
    return false;
  }
  const id = userId ?? (await supabase.auth.getUser()).data.user?.id;
  logUserActivity(id, "role_switched", { details: { role: target } });
  return true;
}
