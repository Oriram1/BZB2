import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { ROUTES } from "@/lib/routes";

export default function ParticipationGuard({ children, publishing = false }: { children: ReactNode; publishing?: boolean }) {
  const { user } = useAuth();
  const [result, setResult] = useState<{ id: string; allowed: boolean | null; outsideRange: boolean }>();
  const id = user?.id;
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void supabase.rpc("my_guardian_status").then(({ data, error }) => {
      if (!cancelled) setResult({ id, outsideRange: publishing && data?.tasker_age_known === true && data.eligible === false, allowed: error ? null : data?.can_participate ?? null });
    });
    return () => { cancelled = true; };
  }, [id, publishing]);

  if (!result || result.id !== id) return <p role="status" dir="rtl">בודקים הרשאה לפעילות...</p>;
  if (result.allowed === null) return <p dir="rtl" role="alert" className="p-6 text-center">
    לא הצלחנו לבדוק את אישור ההורה. כדאי לרענן את העמוד. <Link className="underline" to={ROUTES.tasks}>לצפייה במטלות</Link>
  </p>;
  if (result.outsideRange) return <p dir="rtl" role="alert" className="p-6 text-center">
    גילך מחוץ לטווח המותר לפרסום מטלות. <Link className="underline" to={ROUTES.tasks}>לצפייה במטלות</Link>
  </p>;
  return result.allowed ? children : <Navigate replace to={ROUTES.participationConsent} />;
}
