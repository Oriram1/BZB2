import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.100.0";
import { normalizePhone, submitNotice, validIsraeliId } from "./handler.ts";

const VALID_ID = "000000018";

function fakeAdmin(rpcError: { message: string } | null = null) {
  const rpcCalls: [string, Record<string, unknown>][] = [];
  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push([name, args]);
      if (name === "submit_cancellation_notice") {
        return rpcError ? { error: rpcError } : {
          data: { id: "n1", reference: "C-ABCD1234", created_at: "2026-12-18T10:00:00Z" },
        };
      }
      return {};
    },
    from: () => ({ select: () => ({ eq: () => ({ data: [{ user_id: "admin" }] }) }) }),
    auth: { admin: { getUserById: () => ({ data: { user: { email: "staff@example.invalid" } } }) } },
  };
  return { admin: admin as unknown as SupabaseClient, rpcCalls };
}

const body = { full_name: " ישראל  ישראלי ", id_number: "000000018", email: "Buyer@Example.com", phone: "050-123 4567", details: "מנוי רבעוני" };

Deno.test("israeli id check digit", () => {
  assertEquals(validIsraeliId("00000-0018"), VALID_ID);
  assertEquals(validIsraeliId("000000019"), null);
  assertEquals(validIsraeliId("12a"), null);
  assertEquals(normalizePhone(""), null);
  assertEquals(normalizePhone("abc"), "invalid");
});

Deno.test("stores notice, confirms to customer and alerts staff without the id number", async () => {
  const { admin, rpcCalls } = fakeAdmin();
  const mails: { to: string; text: string }[] = [];
  const response = await submitNotice({
    admin, body, userId: null, requesterHash: "h",
    mail: async ({ to, content }) => { mails.push({ to, text: JSON.stringify(content) }); return {}; },
  });
  assertEquals(response.status, 200);
  assertEquals(await response.json(), { reference: "C-ABCD1234", created_at: "2026-12-18T10:00:00Z", email_sent: true });
  assertEquals(rpcCalls[0], ["submit_cancellation_notice", {
    _user_id: null, _full_name: "ישראל ישראלי", _id_number: VALID_ID, _email: "buyer@example.com",
    _phone: "0501234567", _details: "מנוי רבעוני", _requester_hash: "h",
  }]);
  assertEquals(rpcCalls[1][0], "mark_cancellation_confirmation_sent");
  assertEquals(mails.map((m) => m.to), ["buyer@example.com", "staff@example.invalid"]);
  assertEquals(mails.some((m) => m.text.includes(VALID_ID)), false);
});

Deno.test("a failed email keeps the stored notice", async () => {
  const { admin, rpcCalls } = fakeAdmin();
  const response = await submitNotice({
    admin, body, userId: "u1", requesterHash: "h",
    mail: () => Promise.reject(new Error("down")),
  });
  assertEquals(response.status, 200);
  assertEquals((await response.json()).email_sent, false);
  assertEquals(rpcCalls.map(([name]) => name), ["submit_cancellation_notice"]);
});

Deno.test("rejects bad input and throttles", async () => {
  const { admin, rpcCalls } = fakeAdmin();
  const mail = () => Promise.resolve({});
  for (const [patch, code] of [
    [{ full_name: "א" }, "invalid_name"], [{ id_number: "123456789" }, "invalid_id_number"],
    [{ email: "nope" }, "invalid_email"], [{ phone: "12" }, "invalid_phone"],
    [{ details: "x".repeat(1001) }, "details_too_long"],
  ] as const) {
    const response = await submitNotice({ admin, body: { ...body, ...patch }, userId: null, requesterHash: "h", mail });
    assertEquals([response.status, (await response.json()).error], [400, code]);
  }
  assertEquals(rpcCalls.length, 0);
  const throttled = fakeAdmin({ message: "too_many_notices" });
  const response = await submitNotice({ admin: throttled.admin, body, userId: null, requesterHash: "h", mail });
  assertEquals(response.status, 429);
});

Deno.test("extended review is opt-in and leaves the transaction details unchanged", async () => {
  for (const value of [true, false, "true"]) {
    const { admin, rpcCalls } = fakeAdmin();
    const response = await submitNotice({ admin, body: { ...body, extended_review: value },
      userId: null, requesterHash: "h", mail: async () => ({}) });
    assertEquals(response.status, 200);
    assertEquals(rpcCalls[0][1]._extended_review, value === true ? true : undefined);
    assertEquals(rpcCalls[0][1]._details, "מנוי רבעוני");
  }
});
