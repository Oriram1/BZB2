import { birthdayAt } from './fixtures/birth-date';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const localUrl = process.env.DUAL_TEST_SUPABASE_URL;
const serviceKey = process.env.DUAL_TEST_SERVICE_KEY;

test('adds a second role and switches modes without losing either role', async ({ page }) => {
  test.skip(!localUrl || !serviceKey || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(localUrl), 'Requires isolated local Supabase');
  const admin = createClient(localUrl!, serviceKey!, { auth: { persistSession: false } });
  const email = `dual-${crypto.randomUUID()}@example.invalid`;
  const password = `Bzb!${crypto.randomUUID()}A1`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { first_name: 'בדיקה', last_name: 'מקומית', birth_date: birthdayAt(20) } });
  expect(error).toBeNull();
  const userId = data.user!.id;
  try {
    expect((await admin.from('user_roles').insert({ user_id: userId, role: 'bee' })).error).toBeNull();
    await page.addInitScript(() => localStorage.setItem('bzb_location_prompt_snooze', String(Date.now() + 86400000)));
    await page.goto('/login');
    await page.getByRole('button', { name: 'הכרחיות בלבד' }).click();
    await page.getByLabel('אימייל').fill(email);
    await page.getByLabel('סיסמה', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'התחברות', exact: true }).click();
    await expect(page).toHaveURL(/\/tasks/, { timeout: 20000 });
    await page.getByRole('button', { name: 'פתיחת תפריט' }).click();
    await page.getByRole('button', { name: 'פרסום מטלות' }).click();
    // The birth date given at signup is not asked again.
    await expect(page.getByLabel('תאריך לידה')).toHaveCount(0);
    await page.getByRole('button', { name: 'הוספת תפקיד' }).click();
    // A publisher starts on the publish screen.
    await expect(page).toHaveURL(/\/create-task/);
    const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', userId);
    expect(roles?.map((item) => item.role).sort()).toEqual(['bee', 'tasker']);
    await page.getByRole('button', { name: 'פתיחת תפריט' }).click();
    await expect(page.getByRole('button', { name: 'פרסום מטלות' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('link', { name: 'צור מטלה' })).toBeVisible();
    await page.getByRole('button', { name: 'ביצוע מטלות' }).click();
    await page.getByRole('button', { name: 'פתיחת תפריט' }).click();
    await expect(page.getByRole('button', { name: 'ביצוע מטלות' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('link', { name: 'צור מטלה' })).toHaveCount(0);
    await page.reload();
    await page.getByRole('button', { name: 'פתיחת תפריט' }).click();
    await expect(page.getByRole('button', { name: 'ביצוע מטלות' })).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await admin.auth.admin.deleteUser(userId);
  }
});

test('adult worker can opt into publisher role during signup', async ({ page }) => {
  test.skip(!localUrl || !serviceKey || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(localUrl), 'Requires isolated local Supabase');
  const admin = createClient(localUrl!, serviceKey!, { auth: { persistSession: false } });
  const email = `signup-${crypto.randomUUID()}@example.com`;
  let signupUserId: string | undefined;
  try {
    await page.addInitScript(() => localStorage.setItem('bzb_location_prompt_snooze', String(Date.now() + 86400000)));
    await page.route('**/functions/v1/geocode-address', route => route.fulfill({ json: { formattedAddress: 'כתובת בדיקה', lat: 32, lng: 34 } }));
    await page.goto('/register/worker');
    await page.getByRole('button', { name: 'הכרחיות בלבד' }).click();
    await page.getByLabel('שם פרטי').fill('דנה');
    await page.getByLabel('שם משפחה').fill('בדיקה');
    await page.getByLabel('תאריך לידה').fill(birthdayAt(20));
    await page.getByLabel('ארצה גם להציע מטלות').check();
    await page.getByRole('radio').first().click();
    await page.getByLabel('כתובת', { exact: true }).fill('כתובת בדיקה');
    await page.getByLabel('אימייל').fill(email);
    await page.getByLabel('טלפון').fill('0501234567');
    await page.getByLabel('סיסמה', { exact: true }).fill('Example!123');
    await page.getByRole('checkbox', { name: /תנאי השימוש/ }).check();
    const signupResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/auth/v1/signup' && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'יצירת חשבון', exact: true }).click();
    const signup = await (await signupResponse).json();
    signupUserId = signup.user?.id ?? signup.id;
    await expect(page).toHaveURL(/\/tasks/, { timeout: 20000 });
    expect(signupUserId).toBeTruthy();
    const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', signupUserId!);
    expect(roles?.map((item) => item.role).sort()).toEqual(['bee', 'tasker']);
    await page.getByRole('button', { name: 'פתיחת תפריט' }).click();
    await expect(page.getByRole('button', { name: 'ביצוע מטלות' })).toHaveAttribute('aria-pressed', 'true');
  } finally {
    if (signupUserId) await admin.auth.admin.deleteUser(signupUserId);
  }
});

test('an age-eligible minor can request the publisher role during signup', async ({ page }) => {
  await page.goto('/register/worker');
  await page.getByRole('button', { name: 'הכרחיות בלבד' }).click();
  await page.getByLabel('תאריך לידה').fill(birthdayAt(16));
  await expect(page.getByLabel('ארצה גם להציע מטלות')).toBeVisible();
});

test('an existing publisher can add the worker role and retain publisher access', async ({ page }) => {
  test.skip(!localUrl || !serviceKey || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(localUrl), 'Requires isolated local Supabase');
  const admin = createClient(localUrl!, serviceKey!, { auth: { persistSession: false } });
  const email = `publisher-${crypto.randomUUID()}@example.com`;
  const password = `P!${crypto.randomUUID()}1`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { birth_date: birthdayAt(20) } });
  expect(error).toBeNull();
  const userId = data.user!.id;
  try {
    expect((await admin.from('user_roles').insert({ user_id: userId, role: 'tasker' })).error).toBeNull();
    expect((await admin.from('tasks').insert({ creator_id: userId, category: 'housework', name: 'מטלה שמורה לבדיקה', short_desc: 'בדיקה מקומית', payment: 10 })).error).toBeNull();
    await page.addInitScript(() => localStorage.setItem('bzb_location_prompt_snooze', String(Date.now() + 86400000)));
    await page.goto('/login');
    await page.getByRole('button', { name: 'הכרחיות בלבד' }).click();
    await page.getByLabel('אימייל').fill(email);
    await page.getByLabel('סיסמה', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'התחברות', exact: true }).click();
    await expect(page).toHaveURL(/\/create-task/, { timeout: 20000 });
    await page.getByRole('button', { name: 'פתיחת תפריט' }).click();
    await page.getByRole('button', { name: 'ביצוע מטלות' }).click();
    await page.getByRole('button', { name: 'הוספת תפקיד' }).click();
    await expect(page).toHaveURL(/\/tasks/, { timeout: 20000 });
    const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', userId);
    expect(roles?.map((item) => item.role).sort()).toEqual(['bee', 'tasker']);
    await page.getByRole('button', { name: 'פתיחת תפריט' }).click();
    await expect(page.getByRole('button', { name: 'ביצוע מטלות' })).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/my-tasks?tab=published');
    await expect(page.getByText('מטלה שמורה לבדיקה')).toBeVisible();
  } finally {
    await admin.auth.admin.deleteUser(userId);
  }
});
