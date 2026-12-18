import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { roleLabel } from "@/lib/roles";
import { switchMyRole } from "@/lib/roleSwitch";
import { homePathFor, ROUTES, type AppRole } from "@/lib/routes";

/** The question both places that offer a role change put to the person. */
export const roleSwitchQuestion = (current: string, target: string) =>
  `החשבון רשום כ${roleLabel(current)}. להוסיף גם אפשרות של ${roleLabel(target)}? התפקיד הקיים יישמר.`;

/** Moves the signed-in account to `target`, then takes it home. Returns whether the role changed. */
export function useRoleSwitch() {
  const navigate = useNavigate();
  const { user, refreshUserState } = useAuth();
  const [switching, setSwitching] = useState(false);

  const switchTo = async (target: AppRole) => {
    setSwitching(true);
    const switched = await switchMyRole(target, user?.id, () => navigate(ROUTES.guardianConsent));
    setSwitching(false);
    if (!switched) return false;
    await refreshUserState();
    toast.success(`עברתם לתפקיד ${roleLabel(target)}`);
    navigate(homePathFor(target), { replace: true });
    return true;
  };

  return { switching, switchTo };
}
