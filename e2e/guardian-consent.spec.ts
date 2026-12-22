import { birthdayAt } from "./fixtures/birth-date";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const localUrl = process.env.DUAL_TEST_SUPABASE_URL;
const serviceKey = process.env.DUAL_TEST_SERVICE_KEY;
const agreement = "נוסח הסכמה לדוגמה לצורך בדיקה מקומית בלבד.";

async function hidePrompts(page: Page) {
  await page.addInitScript(() => localStorage.setItem("bzb_location_prompt_snooze", String(Date.now() + 86400000)));
}

async function login(page: Page, email: string, password: string) {
  await hidePrompts(page);
  await page.goto("/login");
  const cookies = page.getByRole("button", { name: "הכרחיות בלבד" });
  if (await cookies.isVisible()) await cookies.click();
  await page.getByLabel("אימייל").fill(email);
  await page.getByLabel("סיסמה", { exact: true }).fill(password);
  await page.getByRole("button", { name: "התחברות", exact: true }).click();
  await expect(page).toHaveURL(/\/tasks/);
}

test("an administrator configures age limits and personally approves a guardian submission", async ({ page, context }, testInfo) => {
  test.skip(!localUrl || !serviceKey || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(localUrl), "Requires an isolated local Supabase");
  const service = createClient(localUrl!, serviceKey!, { auth: { persistSession: false } });
  const suffix = crypto.randomUUID();
  const adminEmail = `guardian-admin-${suffix}@example.com`;
  const minorEmail = `guardian-minor-${suffix}@example.com`;
  const guardianEmail = `guardian-contact-${suffix}@example.com`;
  const password = `Bzb!${suffix}A1`;
  const token = suffix.replaceAll("-", "").repeat(2);
  const accountIds: string[] = [];
  try {
    for (const [email, name, dob] of [[adminEmail, "מנהל בדיקה", undefined], [minorEmail, "מבקש בדיקה", birthdayAt(16)]]) {
      const created = await service.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { first_name: name, birth_date: dob },
      });
      expect(created.error).toBeNull();
      accountIds.push(created.data.user!.id);
    }
    const [adminId, minorId] = accountIds;
    expect((await service.from("user_roles").insert([{ user_id: adminId, role: "admin" }, { user_id: minorId, role: "bee" }])).error).toBeNull();
    await login(page, adminEmail, password);
    await page.goto("/admin");
    await page.getByRole("tab", { name: "טווחי גיל" }).click();
    await page.screenshot({ path: testInfo.outputPath("age-settings.png") });
    const worker = page.locator("form").filter({ hasText: "מבצעי מטלות" });
    await expect(worker.getByLabel("גיל מקסימום")).toBeVisible();
    await worker.getByLabel("גיל מקסימום").fill("20");
    await worker.getByRole("button", { name: "שמירת טווח" }).click();
    await expect(page.getByText("טווח הגילים נשמר")).toBeVisible();
    await expect(worker.getByLabel("גיל מקסימום")).toHaveValue("20");
    await page.getByRole("tab", { name: "אישורי הורים" }).click();
    await expect(page.getByLabel("מציעי מטלות צריכים אישור מתחת לגיל")).toHaveValue("18");
    await page.getByLabel("נוסח ההסכמה שאושר לפרסום").fill(agreement);
    await page.getByRole("button", { name: "שמירת הגדרות אישור" }).click();
    await expect(page.getByText("הגדרות האישור נשמרו")).toBeVisible();

    const minor = await context.browser()!.newPage({ baseURL: process.env.E2E_BASE_URL, viewport: page.viewportSize()! });
    await login(minor, minorEmail, password);
    await minor.goto("/register/tasker");
    await minor.getByRole("button", { name: "הוספת תפקיד" }).click();
    await expect(minor).toHaveURL(/\/guardian-consent/);
    await expect(minor.getByRole("heading", { name: "אישור הורה להצעת מטלות" })).toBeVisible();
    // The local transport issues a real DB invitation without contacting an external recipient.
    let requestId = "";
    await minor.route("**/functions/v1/guardian-consent", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ action: "invite", email: guardianEmail });
      const issued = await service.rpc("issue_guardian_request", { account: minorId, email: guardianEmail, token });
      expect(issued.error).toBeNull();
      requestId = issued.data;
      await route.fulfill({ json: { ok: true } });
    });
    await minor.getByLabel("כתובת האימייל של ההורה או האפוטרופוס").fill(guardianEmail);
    await minor.getByRole("button", { name: "שליחת קישור להורה" }).click();
    await expect(minor.getByText("הבקשה ממתינה לאישור ההורה.")).toBeVisible();

    const parent = await context.browser()!.newPage({ baseURL: process.env.E2E_BASE_URL, viewport: page.viewportSize()! });
    await hidePrompts(parent);
    await parent.goto(`/guardian-invitation#${token}`);
    await parent.getByRole("button", { name: "הכרחיות בלבד" }).click();
    await expect(parent.getByText(agreement)).toBeVisible();
    await parent.screenshot({ path: testInfo.outputPath("parent-invitation.png") });
    await parent.getByLabel("שם מלא של ההורה או האפוטרופוס").fill("הורה לדוגמה");
    await parent.getByLabel("קשר למבקש").selectOption("parent");
    await parent.getByRole("checkbox", { name: /קראתי את הנוסח/ }).check();
    const submitResponse = parent.waitForResponse((response) =>
      response.url().endsWith("/functions/v1/guardian-consent") && response.request().method() === "POST");
    await parent.getByRole("button", { name: "שליחת האישור" }).click();
    expect((await submitResponse).ok()).toBe(true);
    await expect(parent.getByText("האישור נשלח לצוות BZB וממתין לבדיקה.")).toBeVisible();
    await parent.goto(`/guardian-invitation#${token}`);
    await parent.reload();
    await expect(parent.getByText("הקישור אינו תקף.", { exact: false })).toBeVisible();
    await parent.close();
    await minor.getByRole("button", { name: "רענון סטטוס" }).click();
    await expect(minor.getByText("ההורה מסר אישור. הבקשה ממתינה להחלטת מנהל.")).toBeVisible();
    const signals = await service.rpc("guardian_review_signals", { request_id: requestId });
    expect(signals.error).toBeNull();
    expect((await service.rpc("record_guardian_recommendation", {
      request_id: requestId, reviewed_submission: signals.data.submitted_at,
      result: { verdict: "complete", reason: "הפרטים שנדרשו הושלמו." },
    })).error).toBeNull();
    await page.getByRole("button", { name: "רענון", exact: true }).click();
    const request = page.locator("article").filter({ hasText: guardianEmail });
    await expect(request.getByText(/המלצת AI: נראה תקין/)).toBeVisible();
    await request.screenshot({ path: testInfo.outputPath("admin-review.png") });
    expect((await service.from("user_roles").select("role").eq("user_id", minorId)).data).toEqual([{ role: "bee" }]);
    await request.getByRole("button", { name: "אישור הבקשה" }).click();
    await expect(request).toHaveCount(0);
    await minor.getByRole("button", { name: "רענון סטטוס" }).click();
    await minor.getByRole("button", { name: "מעבר להצעת מטלות" }).click();
    await expect(minor).toHaveURL(/\/tasks/);
    await minor.close();
    await page.getByRole("tab", { name: "טווחי גיל" }).click();
    await worker.getByLabel("גיל מקסימום").fill("21");
    await worker.getByRole("button", { name: "שמירת טווח" }).click();
    await expect(page.getByText("טווח הגילים נשמר").last()).toBeVisible();
  } finally {
    for (const id of accountIds) await service.auth.admin.deleteUser(id);
  }
});
