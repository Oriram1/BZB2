import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { consumeGoogleSignupRole, startGoogleAuth, type GoogleSignupRole } from "@/lib/googleAuth";
import { AddRoleDialog } from "@/components/AddRoleDialog";
import { fetchUserRoles } from "@/contexts/AuthContext";
import { postAuthStep } from "@/lib/postAuth";
import { cn } from "@/lib/utils";
import googleLogo from "@/assets/google-g.svg";

interface GoogleAuthButtonProps {
  role?: GoogleSignupRole;
  /** The create-account form words the same button as signing up. */
  signup?: boolean;
}

/** A quick load passes unnoticed; past this the button says what it is waiting for. */
const SLOW_LOAD_MS = 600;
const GOOGLE_FAILED = "החיבור עם Google לא הצליח. כדאי לנסות שוב.";
/** Google and Supabase report in English; only our own Hebrew messages are fit to show. */
const messageOf = (error: unknown) =>
  error instanceof Error && /[\u0590-\u05FF]/.test(error.message) ? error.message : GOOGLE_FAILED;

/**
 * Google's own button lies invisibly over ours, because only a press on it may
 * open the Google window. Closing that window reports nothing, so the button
 * simply stays ready; a refused sign-in sets it up again for another try.
 */
const GoogleAuthButton = ({ role, signup = false }: GoogleAuthButtonProps) => {
  const [status, setStatus] = useState<"starting" | "ready" | "busy" | "failed">("starting");
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState("");
  const [switchPrompt, setSwitchPrompt] = useState<{ current: string; target: GoogleSignupRole } | null>(null);
  const navigate = useNavigate();
  const startedRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const label = signup ? "הרשמה עם Google" : "התחברות עם Google";

  const start = useCallback(async () => {
    const container = containerRef.current;
    if (!container) return;
    setStatus("starting");
    let rendered = false;
    try {
      const user = await startGoogleAuth(role, container, {
        text: signup ? "signup_with" : "signin_with",
        onReady: () => { rendered = true; setStatus("ready"); },
        onCredential: () => { setError(""); setStatus("busy"); },
      });
      const { roles } = await fetchUserRoles(user.id);
      const step = postAuthStep(roles, role ?? null);
      consumeGoogleSignupRole();
      if (step.to === undefined) setSwitchPrompt({ current: step.switchFrom, target: step.switchTo });
      else navigate(step.to, { replace: roles.length > 0 });
    } catch (failure) {
      setError(messageOf(failure));
      if (rendered) void start();
      else setStatus("failed");
    }
  }, [navigate, role, signup]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void start();
  }, [start]);

  useEffect(() => {
    setSlow(false);
    if (status !== "starting") return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => window.clearTimeout(timer);
  }, [status]);

  const ready = status === "ready";
  const waiting = status === "busy" || slow;
  return (
    <div className="mx-auto w-full max-w-[400px]">
      <div className="relative h-12 w-full rounded-full focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
        {/* Colours, border and logo size follow Google's branding guidelines for the light button. */}
        <Button
          type="button"
          variant="outline"
          disabled={status === "starting" || status === "busy"}
          onClick={() => { setError(""); void start(); }}
          tabIndex={ready ? -1 : undefined}
          aria-hidden={ready || undefined}
          aria-busy={waiting || undefined}
          className="absolute inset-0 h-12 w-full gap-2.5 rounded-full border border-[#747775] bg-white text-sm font-medium leading-5 text-[#1F1F1F] hover:bg-[#F8FAFD] hover:text-[#1F1F1F] disabled:opacity-100"
        >
          {waiting
            ? <Loader2 size={20} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            : <img src={googleLogo} alt="" aria-hidden="true" className="size-5" />}
          {status === "busy" ? "מתחברים..." : slow ? "Google בטעינה, עוד רגע..." : label}
        </Button>
        <div ref={containerRef} className={cn("absolute inset-0 z-10 flex items-center justify-center overflow-hidden rounded-full opacity-0", !ready && "invisible")} />
      </div>
      {error && <p role="alert" className="mt-2 text-center text-xs font-medium leading-[18px] text-destructive">{error}</p>}

      {switchPrompt && (
        <AddRoleDialog
          current={switchPrompt.current}
          target={switchPrompt.target}
          onCancel={() => { setSwitchPrompt(null); void start(); }}
          onDone={() => setSwitchPrompt(null)}
        />
      )}
    </div>
  );
};

export default GoogleAuthButton;
