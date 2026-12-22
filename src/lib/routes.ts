import type { Database } from "@/integrations/supabase/types";

export type AppRole = Database["public"]["Enums"]["app_role"];

export const ROUTES = {
  home: "/",
  about: "/about",
  auth: "/auth",
  /** First visit only: what BZB is, before the welcome screen. */
  onboarding: "/onboarding",
  login: "/login",
  resetPassword: "/reset-password",
  authCallback: "/auth/callback",
  appGoogleAuth: "/app-google-auth",
  participationConsent: "/guardian-consent?action=participate",
  guardianConsent: "/guardian-consent",
  guardianInvitation: "/guardian-invitation",
  /** Creating an account; without a role the form asks for one. */
  register: "/register/:role?",
  createAccount: "/register",
  createTask: "/create-task",
  tasks: "/tasks",
  task: "/task/:id",
  myTasks: "/my-tasks",
  myPublishedTasks: "/my-tasks?tab=published",
  myCompletedTasks: "/my-tasks?tab=performing&completed=1",
  pricing: "/pricing",
  subscription: "/subscription",
  billingReturn: "/billing/return",
  parentView: "/parent/view/:token",
  settings: "/settings",
  chat: "/chat",
  profile: "/profile",
  publicProfile: "/profile/:userId",
  privacy: "/privacy",
  terms: "/terms",
  help: "/help",
  cancelTransaction: "/cancel-transaction",
  admin: "/admin",
} as const;

/** The task board: the neutral home when nothing is known about the account. */
export const HOME_PATH = ROUTES.tasks;

/**
 * Where a signed-in account starts: a publisher on the publish screen, a
 * performer (or an account with no working role yet) on the task board.
 */
export const homePathFor = (activeRole: string | null | undefined) =>
  activeRole === "tasker" ? ROUTES.createTask : ROUTES.tasks;

/** Where a signed-in person lands to finish a task form that was waiting for a saved card. */
export const CREATE_TASK_RESUME_PATH = `${ROUTES.createTask}?resume=1`;

export const registerPath = (role: string) => `/register/${role}`;

const TASKER: AppRole[] = ["tasker"];
const TASKER_OR_BEE: AppRole[] = ["tasker", "bee"];

/** Routes only some roles may open: App.tsx guards them with these, and the nav menus list them to the same roles. */
export const ROUTE_ROLES: Record<string, AppRole[]> = {
  [ROUTES.createTask]: TASKER,
  [ROUTES.myTasks]: TASKER_OR_BEE,
  [ROUTES.subscription]: TASKER,
  [ROUTES.billingReturn]: TASKER,
  [ROUTES.chat]: TASKER_OR_BEE,
  [ROUTES.profile]: TASKER_OR_BEE,
};
