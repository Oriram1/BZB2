import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { startGoogleAuth, type GoogleSignupRole } from "@/lib/googleAuth";

/** The only place the mobile app may be sent back to. Never taken from the URL. */
const APP_RETURN_URL = "bzb://auth/callback";
const STATE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * Opened by the BZB mobile app in the system browser sheet. Runs the normal Google Identity
 * sign-in on bzb-web.com (so Google shows this site, not the Supabase host), then hands the
 * session back to the app through the URL fragment, echoing the app's one-time `state`.
 */
const AppGoogleAuth = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);
  const [message, setMessage] = useState("");
  const params = new URLSearchParams(window.location.search);
  const state = params.get("state") ?? "";
  const role = params.get("role");
  const validState = STATE_PATTERN.test(state);

  useEffect(() => {
    if (startedRef.current || !validState || !containerRef.current) return;
    startedRef.current = true;
    const signupRole: GoogleSignupRole | undefined = role === "tasker" || role === "bee" ? role : undefined;
    void startGoogleAuth(signupRole, containerRef.current)
      .then(async () => {
        const { data, error } = await supabase.auth.getSession();
        if (error || !data.session) throw new Error("no session");
        const fragment = new URLSearchParams({ access_token: data.session.access_token, refresh_token: data.session.refresh_token, state });
        // This browser sheet is not the user's session: drop it before leaving the page.
        await supabase.auth.signOut({ scope: "local" });
        window.location.replace(`${APP_RETURN_URL}#${fragment.toString()}`);
      })
      .catch(() => setMessage("החיבור עם Google לא הצליח. אפשר לסגור ולנסות שוב."));
  }, [role, state, validState]);

  if (!validState) return <p dir="rtl" className="p-6 text-center">הקישור לא תקין.</p>;
  return (
    <main dir="rtl" className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      <h1 className="text-lg font-semibold">התחברות ל-BZB עם Google</h1>
      <div ref={containerRef} className="h-12 w-full max-w-[400px]" />
      {message ? <p role="alert" className="text-center text-sm">{message}</p> : null}
    </main>
  );
};

export default AppGoogleAuth;
