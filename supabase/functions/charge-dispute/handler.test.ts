import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.100.0";
import { closeDispute, openDispute } from "./handler.ts";

const ID = "11111111-2222-3333-4444-555555555555";

function fakeAdmin(rpcError: { message: string } | null = null) {
  const rpcCalls: [string, Record<string, unknown>][] = [];
  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push([name, args]);
      if (rpcError && name !== "mark_charge_dispute_mail") return { error: rpcError };
      if (name === "open_charge_dispute") {
        return { data: { id: "d1", reference: "D-ABCD1234", created_at: "2026-12-18T10:00:00Z", amount: 30, inquiry_due: "2027-01-03", answer_due: "2027-01-18" } };
      }
      if (name === "close_charge_dispute") {
        return { data: { id: "d1", reference: "D-ABCD1234", user_id: "u1", refund_amount: 30, answer: "בדקנו.\nחויבתם פעמיים." } };
      }
      return {};
    },
    from: () => ({ select: () => ({ eq: () => ({ data: [{ user_id: "admin" }] }) }) }),
    auth: { admin: { getUserById: (id: string) => ({ data: { user: { email: `${id}@example.invalid` } } }) } },
  };
  return { admin: admin as unknown as SupabaseClient, rpcCalls };
}

const collect = () => {
  const mails: { to: string; text: string }[] = [];
  const mail = async ({ to, content }: { to: string; content: unknown }) => { mails.push({ to, text: JSON.stringify(content) }); return {}; };
  return { mails, mail: mail as never };
};

Deno.test("open: stores, confirms with the due dates, alerts staff", async () => {
  const { admin, rpcCalls } = fakeAdmin();
  const { mails, mail } = collect();
  const res = await openDispute({ admin, userId: "u1", body: { kind: "order", id: ID, details: "חויבתי פעמיים" }, mail });
  assertEquals(res.status, 200);
  assertEquals(rpcCalls[0][0], "open_charge_dispute");
  assertEquals(mails.length, 2);
  assertEquals(mails[0].to, "u1@example.invalid");
  assertEquals(mails[0].text.includes("D-ABCD1234"), true);
  assertEquals(rpcCalls.some(([n, a]) => n === "mark_charge_dispute_mail" && a._which === "confirmation"), true);
});

Deno.test("open: rejects bad input and maps known errors", async () => {
  const { admin } = fakeAdmin();
  assertEquals((await openDispute({ admin, userId: "u1", body: { kind: "x", id: ID, details: "abcdef" } })).status, 400);
  assertEquals((await openDispute({ admin, userId: "u1", body: { kind: "order", id: ID, details: "ab" } })).status, 400);
  const dup = fakeAdmin({ message: "dispute_already_open" });
  assertEquals((await openDispute({ admin: dup.admin, userId: "u1", body: { kind: "order", id: ID, details: "abcdef" } })).status, 409);
});

Deno.test("close: emails the written answer with the refund", async () => {
  const { admin, rpcCalls } = fakeAdmin();
  const { mails, mail } = collect();
  const res = await closeDispute({ admin, adminId: "a1", body: { id: ID, outcome: "overcharge_refunded", refund_amount: 30, answer: "בדקנו ומצאנו חיוב כפול" }, mail });
  assertEquals(res.status, 200);
  assertEquals(mails.length, 1);
  assertEquals(mails[0].text.includes("30 ₪"), true);
  assertEquals(rpcCalls.some(([n, a]) => n === "mark_charge_dispute_mail" && a._which === "answer"), true);
});

Deno.test("a reused transfer reference blocks closure before any customer email", async () => {
  const { admin, rpcCalls } = fakeAdmin({ message: "proof_used" });
  const { mails, mail } = collect();
  const res = await closeDispute({ admin, adminId: "a1", mail,
    body: { id: ID, outcome: "overcharge_refunded", refund_amount: 25, proof: " EXT-123 ", answer: "הוחזר סכום הגבייה העודף" },
  });
  assertEquals(res.status, 400);
  assertEquals(rpcCalls[0][1]._proof, "EXT-123");
  assertEquals(mails.length, 0);
});
