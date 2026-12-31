import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { homePathFor, ROUTES } from "@/lib/routes";

/**
 * The app's front door ("/"). A guest goes to the welcome screen; the
 * introduction belongs to a publisher's sign-up (see Register). A signed-in
 * account lands on its own home: the publish screen for a publisher, the task
 * board for a performer. The opening logo animation (BzbIntro) plays above
 * whichever page this leads to, so nothing waits on it.
 */
const AppEntry = () => {
  const { user, roles, activeRole, loading } = useAuth();

  if (loading) return <div className="figma min-h-screen bg-background" aria-busy="true" />;
  if (!user) return <Navigate to={ROUTES.auth} replace />;
  // A publisher sign-up that still waits for a parent's consent has no working role yet.
  // The flag lives in app_metadata: the server writes it, the account cannot change it.
  const awaitingGuardian = user.app_metadata?.requested_guardian_flow === true && !roles.includes("tasker") && !activeRole;
  return <Navigate to={awaitingGuardian ? ROUTES.guardianConsent : homePathFor(activeRole)} replace />;
};

export default AppEntry;
