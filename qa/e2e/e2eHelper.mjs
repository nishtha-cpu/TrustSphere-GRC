import { expect } from '@playwright/test';

export async function loginViaUI(page, email, password, tenantId) {
  await page.goto('/');
  await expect(page.locator('#email')).toBeVisible();
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.fill('#tenantId', String(tenantId));
  await page.click('button[type="submit"]');
  await expect(page.locator('header .brand-title')).toBeVisible({ timeout: 10_000 });
}

export async function logoutViaUI(page) {
  await page.click('.logout-btn');
  await expect(page.locator('#email')).toBeVisible({ timeout: 10_000 });
}
