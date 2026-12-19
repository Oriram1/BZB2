import type { CronContext } from "./auth.ts";

type Activity = {
  total_earned: number;
  total_tasks: number;
  completed: number;
  tasks: {
    status: string; task_status: string; name: string; location: string | null;
    applied_at: string; payment: number; payment_type: string; short_desc: string; category: string;
  }[];
};

export async function parentActivity(admin: CronContext["admin"], child: string, since?: Date): Promise<Activity> {
  const { data, error } = await admin.rpc("parent_activity", { _child: child, _since: since?.toISOString() ?? null });
  if (error || !Array.isArray(data?.tasks)) throw new Error("parent_activity_unavailable");
  return data;
}
