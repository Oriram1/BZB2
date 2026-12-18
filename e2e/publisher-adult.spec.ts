import { test, expect } from '@playwright/test';

// Renders the sign-up form only; nothing is submitted.
test('an adult publisher ticks 18+ instead of giving a birth date', async ({ page }) => {
  await page.goto('/register/tasker');
  await page.getByRole('button', { name: 'הכרחיות בלבד' }).click();
  await expect(page.getByLabel('תאריך לידה')).toBeVisible();
  await page.getByLabel('אני בן/בת 18 ומעלה').check();
  await expect(page.getByLabel('תאריך לידה')).toHaveCount(0);
  await page.getByLabel('אני בן/בת 18 ומעלה').uncheck();
  await expect(page.getByLabel('תאריך לידה')).toBeVisible();
});

test('a performer is not offered the 18+ shortcut', async ({ page }) => {
  await page.goto('/register/worker');
  await page.getByRole('button', { name: 'הכרחיות בלבד' }).click();
  await expect(page.getByLabel('תאריך לידה')).toBeVisible();
  await expect(page.getByLabel('אני בן/בת 18 ומעלה')).toHaveCount(0);
});
