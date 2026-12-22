import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

async function loadAgeLimits() {
  const { data, error } = await supabase.rpc("get_role_age_limits");
  if (error) throw error;
  const bee = data?.find((row) => row.role === "bee");
  const tasker = data?.find((row) => row.role === "tasker");
  if (!bee || !tasker) throw new Error("role_age_limits_unavailable");
  return { bee, tasker };
}

export function useRoleAgeLimits(enabled = true) {
  return useQuery({
    queryKey: ["role-age-limits"],
    queryFn: loadAgeLimits,
    enabled,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export function ageRangeText(limit: { min_age: number; max_age: number | null }) {
  return limit.max_age == null ? `מגיל ${limit.min_age}` : `בגילים ${limit.min_age} עד ${limit.max_age} כולל`;
}
