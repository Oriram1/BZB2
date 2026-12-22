import type { AppRole } from "@/lib/routes";

export const ROLE_NOTICE_EVENT = "bzb:role-switched";

/** Asks the app-level RoleSwitchNotice to say which role the account is now in. It outlives the navigation that follows. */
export const showRoleNotice = (role: AppRole) => {
  window.dispatchEvent(new CustomEvent<AppRole>(ROLE_NOTICE_EVENT, { detail: role }));
};
