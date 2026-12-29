import { test, expect } from '@playwright/test';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { loginViaUI, logoutViaUI } from './e2eHelper.mjs';

test.describe('E2E 01: Authentication, Session & Responsive Smoke', () => {
  let fx;

  test.beforeAll(async () => {
    fx = await createQaFixtures(`e2e01_${Date.now()}`);
  });

  test.afterAll(async () => {
    await cleanupQaFixtures(fx);
  });

  test('login page has empty email/password and anti-autofill attributes', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#email')).toHaveValue('');
    await expect(page.locator('#password')).toHaveValue('');
    await expect(page.locator('#email')).toHaveAttribute('autocomplete', 'off');
    await expect(page.locator('#password')).toHaveAttribute('autocomplete', 'new-password');
  });

  test('invalid password shows generic error without reloading page (BUG-001)', async ({ page }) => {
    await page.goto('/');
    await page.fill('#email', fx.usersA.sysAdmin.email);
    await page.fill('#password', 'WrongPassword!123');
    await page.fill('#tenantId', String(fx.tenantAId));
    await page.click('button[type="submit"]');

    const alert = page.locator('[role="alert"]');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Invalid email or password');
    await expect(page.locator('#email')).toHaveValue(fx.usersA.sysAdmin.email);
  });

  test('unknown email shows identical generic error without leaking existence', async ({ page }) => {
    await page.goto('/');
    await page.fill('#email', 'unknown.user@qa.invalid');
    await page.fill('#password', fx.password);
    await page.fill('#tenantId', String(fx.tenantAId));
    await page.click('button[type="submit"]');

    const alert = page.locator('[role="alert"]');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Invalid email or password');
  });

  test('valid login, refresh persistence, logout, and responsive narrow viewport', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await expect(page.locator('.page-title')).toContainText('Executive Privacy & Compliance Dashboard');

    // Refresh preserves session
    await page.reload();
    await expect(page.locator('.page-title')).toContainText('Executive Privacy & Compliance Dashboard');

    // Narrow viewport check (mobile 390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('header .brand-title')).toBeVisible();
    await expect(page.locator('.page-title')).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });

    // Logout clears session and blocks protected view on reload/back
    await logoutViaUI(page);
    await page.reload();
    await expect(page.locator('#email')).toBeVisible();
  });
});
