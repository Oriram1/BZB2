import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { markOnboardingSeen, onboardingSeen } from "@/lib/onboarding";
import { homePathFor, ROUTES } from "@/lib/routes";

/**
 * The app's front door ("/"). A guest gets the introduction on the first visit
 * and the welcome screen from then on. A
 * signed-in account lands on its own home: the publish screen for a
 * publisher, the task board for a performer. The opening logo animation
 * (BzbIntro) plays above whichever page this leads to, so nothing waits on it.
 */
const AppEntry = () => {
  const { user, roles, activeRole, loading } = useAuth();

  // Someone who has an account here knows the app, also after signing out.
  useEffect(() => { if (user) markOnboardingSeen(); }, [user]);

  if (loading) return <div className="figma min-h-screen bg-background" aria-busy="true" />;
  if (!user) return <Navigate to={onboardingSeen() ? ROUTES.auth : ROUTES.onboarding} replace />;
  // A publisher sign-up that still waits for a parent's consent has no working role yet.
  const awaitingGuardian = user.user_metadata.requested_guardian_flow === true && !roles.includes("tasker") && !activeRole;
  return <Navigate to={awaitingGuardian ? ROUTES.guardianConsent : homePathFor(activeRole)} replace />;
};

export default AppEntry;
