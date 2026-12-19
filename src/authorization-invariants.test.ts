import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const migrationsDir = resolve(root, "supabase/migrations");

// Migrations are applied in filename order, so the last definition of a function
// wins. Asserting against the first one found would pass forever while the live
// database ran something else entirely.
const migrations = readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(resolve(migrationsDir, file), "utf8") }));

const effectiveFunction = (name: string) => {
  // Anchored on CREATE so the REVOKE/GRANT lines that follow a definition, and
  // name the same function, are not mistaken for the body.
  const marker = `CREATE OR REPLACE FUNCTION public.${name}(`;
  for (const { sql } of [...migrations].reverse()) {
    const start = sql.lastIndexOf(marker);
    if (start === -1) continue;
    const end = sql.indexOf("$$;", start);
    expect(end, `${name} definition is not $$-quoted`).toBeGreaterThan(start);
    return sql.slice(start, end);
  }
  throw new Error(`no migration defines ${name}`);
};

const allSql = migrations.map((m) => m.sql).join("\n");

describe("authorization invariants", () => {
  // The "change member to admin in devtools" attack only works when the server
  // takes the client's word for the role. Everything below is what makes the
  // browser's copy of the role cosmetic.

  it("never lets a client grant itself admin", () => {
    const guard = effectiveFunction("prevent_role_escalation");
    // The INSERT policy on user_roles only checks auth.uid() = user_id, so the
    // trigger is the sole thing standing between a signed-in user and admin.
    expect(guard).toContain("NEW.role = 'admin'");
    expect(guard).toContain("private.has_role(auth.uid(), 'admin')");
    expect(guard).toContain("admin_role_not_self_assignable");
    // auth.uid() IS NULL means service_role or a psql session — the only place
    // admin may be granted. If that escape ever stops being paired with an
    // authenticated check, self-assignment is back.
    expect(guard).toMatch(/auth\.uid\(\) IS NOT NULL AND NOT private\.has_role/);
  });

  it("keeps the escalation guard attached to user_roles inserts", () => {
    expect(allSql).toMatch(
      /CREATE TRIGGER enforce_role_invariants\s+BEFORE INSERT ON public\.user_roles/,
    );
  });

  it("forbids clients from rewriting an existing role row", () => {
    // Without this, the guard above is pointless: a user would simply UPDATE
    // their own row instead of inserting a second one.
    expect(allSql).toContain("REVOKE UPDATE, DELETE ON public.user_roles FROM anon, authenticated");
  });

  it("keeps parent separate and checks the independent age and consent rules when assigning a role", () => {
    const guard = effectiveFunction("prevent_role_escalation");
    expect(guard).toContain("one_role_per_user");
    expect(guard).toContain("role = 'parent'");
    expect(guard).toContain("private.role_age_allowed(NEW.role, years)");
    expect(guard).toContain("private.guardian_required(NEW.role, years)");
    expect(guard).toContain("status = 'approved'");
  });

  it("does not let the sanctioned role switch reach admin", () => {
    const fn = effectiveFunction("switch_my_role");
    expect(fn).toContain("target_role NOT IN ('tasker'::public.app_role, 'bee'::public.app_role)");
    expect(fn).toContain("role_switch_not_allowed");
    // No existing functional role or admin grant is deleted.
    expect(fn).not.toMatch(/DELETE FROM public\.user_roles/);
  });

  it("enables row level security on every table it creates", () => {
    const created = new Set<string>();
    const guarded = new Set<string>();
    for (const { sql } of migrations) {
      for (const [, table] of sql.matchAll(
        /CREATE TABLE (?:IF NOT EXISTS )?(?:(?:public|private)\.)?([a-z_][a-z_0-9]*)/g,
      )) {
        created.add(table);
      }
      for (const [, table] of sql.matchAll(
        /ALTER TABLE (?:(?:public|private)\.)?([a-z_][a-z_0-9]*)\s+ENABLE ROW LEVEL SECURITY/g,
      )) {
        guarded.add(table);
      }
    }
    expect(created.size).toBeGreaterThan(0);
    expect([...created].filter((table) => !guarded.has(table))).toEqual([]);
  });

  // The public parent page can ask for an address to be added to a child's
  // contact list. Everything that makes that safe rather than reckless is the
  // fact that the browser cannot write the queue directly — only
  // request-parent-contact can, and only after checking a share token. A stray
  // GRANT INSERT here would let anyone queue a stranger against any child id.
  it("never lets a client write the parent request queue", () => {
    const grants = [...allSql.matchAll(/GRANT ([^;]+) ON public\.parent_contact_requests TO ([^;]+);/g)];
    expect(grants.length, "no grants found on parent_contact_requests").toBeGreaterThan(0);
    for (const [, privileges, roles] of grants) {
      if (/anon|authenticated/.test(roles)) {
        expect(privileges, `parent_contact_requests grants INSERT to ${roles.trim()}`)
          .not.toMatch(/INSERT|ALL/);
      }
    }
    expect(allSql, "parent_contact_requests has an INSERT policy")
      .not.toMatch(/CREATE POLICY[^;]+ON public\.parent_contact_requests FOR INSERT/);
  });

  // A parent's preferences are edited from a page with no session, so the token
  // is the only credential. If parent_contacts ever became updatable by anon,
  // that token would stop being a scoping mechanism and start being decoration.
  it("keeps parent_contacts unwritable except through service_role", () => {
    const grants = [...allSql.matchAll(/GRANT ([^;]+) ON public\.parent_contacts TO ([^;]+);/g)];
    expect(grants.length, "no grants found on parent_contacts").toBeGreaterThan(0);
    for (const [, privileges, roles] of grants) {
      if (/anon/.test(roles)) {
        expect(privileges, `parent_contacts is granted to anon`).toEqual("");
      }
      if (/authenticated/.test(roles)) {
        expect(privileges, "parent_contacts grants UPDATE to authenticated")
          .not.toMatch(/UPDATE|ALL/);
      }
    }
  });

  it("never ships a service role key to the browser", () => {
    // This key bypasses RLS entirely. One of these in client code makes every
    // other guard in this file decorative.
    const clientFiles = [
      "src/integrations/supabase/client.ts",
      "src/contexts/AuthContext.tsx",
      "src/pages/Register.tsx",
      "src/pages/Admin.tsx",
    ];
    for (const file of clientFiles) {
      const source = readFileSync(resolve(root, file), "utf8");
      expect(source, `${file} references a service role key`).not.toMatch(/service_role|SERVICE_ROLE/);
    }
  });
});
