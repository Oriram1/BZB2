import { assertEquals } from "jsr:@std/assert@1";
import type { CronContext } from "../_shared/auth.ts";
import { buildChildCard } from "./handler.ts";

Deno.test("archived-only daily activity shows just reported money, never archive details", async () => {
  const since = new Date("2026-12-17T22:00:00Z");
  const profile = { select: () => profile, eq: () => profile, maybeSingle: () => ({data:{first_name:"דן"}}) };
  for (const total of [0, 73.5]) {
    const admin = {
      from: (table: string) => { assertEquals(table,"profiles"); return profile; },
      rpc: (name: string, args: unknown) => {
        assertEquals(name, "parent_activity");
        assertEquals(args, {_child:"child",_since:since.toISOString()});
        return {data:{tasks:[],total_earned:total}};
      },
    } as unknown as CronContext["admin"];
    const card = await buildChildCard(admin,"child",since);
    assertEquals(card, total ? {title:"דן", lines:["תשלומים שמציעי מטלות דיווחו עליהם היום בסך ₪73.5"], events:1, earned:73.5} : null);
  }
});
