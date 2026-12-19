import { assertEquals } from "jsr:@std/assert@1";
import { type CronContext } from "../_shared/auth.ts";
import { TEST_USER_ID } from "../_shared/testkit.ts";
import { cleanup } from "./handler.ts";

for (const fail of [false, true]) {
  Deno.test(
    fail
      ? "storage failure leaves retry and alerts staff"
      : "acknowledge only confirmed storage deletions",
    async () => {
      const path = TEST_USER_ID + "/1.jpg";
      const alerts: string[] = [];
      const calls: unknown[] = [];
      const admin = {
        rpc: (name: string, args: unknown) => {
          if (name === "retention_batch") {
            return {
              data: { files: [{ id: "file", bucket: "task-images", path }] },
            };
          }
          calls.push(args);
          return {};
        },
        storage: {
          from: (bucket: string) => ({
            remove: (paths: string[]) => {
              calls.push([bucket, paths]);
              return fail ? { error: true } : { data: [{ name: path }] };
            },
          }),
        },
        from: () => ({
          select: () => ({ eq: () => ({ data: [{ user_id: "admin" }] }) }),
        }),
        auth: {
          admin: {
            getUserById: () => ({
              data: { user: { email: "admin@example.invalid" } },
            }),
          },
        },
      };
      const response = await cleanup(
        { admin, body: {} } as unknown as CronContext,
        async ({ to }) => {
          alerts.push(to);
          return { id: "mock" };
        },
      );
      assertEquals(response.status, fail ? 500 : 200);
      assertEquals(calls, [["task-images", [path]], {
        _deleted: fail ? [] : ["file"],
        _failed: fail,
      }]);
      assertEquals(alerts, fail ? ["admin@example.invalid"] : []);
    },
  );
}
