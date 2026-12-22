import type { GoogleSignupRole } from "@/lib/googleAuth";
import { registerPath, ROUTES } from "@/lib/routes";

// Every key exists on both arms: the project does not compile with strict null
// checks, so a plain union would not narrow.
type PostAuthStep =
  | { to: string; switchFrom?: undefined; switchTo?: undefined }
  /** The account already has another role; ask before moving it. */
  | { to?: undefined; switchFrom: string; switchTo: GoogleSignupRole };

/**
 * Where a person goes once Google has signed them in. `requested` is the role
 * the screen they started from was for, if any.
 */
export function postAuthStep(roles: string[], requested: GoogleSignupRole | null): PostAuthStep {
  if (roles.length > 0) {
    return requested && !roles.includes(requested)
      ? { switchFrom: roles.find((role) => role !== "admin") ?? roles[0], switchTo: requested }
      // The front door shows the logo and sends each role to its own home.
      : { to: ROUTES.home };
  }
  return { to: requested ? `${registerPath(requested)}?google=1` : `${ROUTES.createAccount}?google=1` };
}
