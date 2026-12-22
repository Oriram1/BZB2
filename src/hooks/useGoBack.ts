import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { hasPreviousAppScreen } from "@/lib/appHistory";
import { ROUTES } from "@/lib/routes";

/**
 * Back returns to the previous screen of the app. On the first screen of the
 * visit (a deep link, or the publish screen the front door opened) there is
 * none: leaving the app would be wrong, and "/" would send a publisher right
 * back here, so a signed-in person goes to the available tasks instead.
 */
export function useGoBack() {
  const navigate = useNavigate();
  const { user } = useAuth();
  return () => {
    if (hasPreviousAppScreen()) navigate(-1);
    else navigate(user ? ROUTES.tasks : ROUTES.home, { replace: true, viewTransition: true });
  };
}
