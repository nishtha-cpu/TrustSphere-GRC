import { test, expect } from '@playwright/test';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { loginViaUI } from './e2eHelper.mjs';

test.describe('E2E 05: Privacy Modules (DPRM, DPIA, Cookie, RoPA, Data Mapping, TPRM, Incidents)', () => {
  let fx;

  test.beforeAll(async () => {
    fx = await createQaFixtures(`e2e05_${Date.now()}`);
  });

  test.afterAll(async () => {
    await cleanupQaFixtures(fx);
  });

  test('DPRM / DSR submit request and view workflow modal', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'DPRM' }).click();
    await expect(page.locator('h1.page-title')).toContainText('Data Principal');

    await page.locator('button', { hasText: 'Log DPRM Request' }).click();
    const modal = page.locator('.modal-backdrop');
    await modal.locator('input').first().fill('e2e.subject@qa.invalid');
    await modal.locator('textarea').fill('Requesting data copy under DPDP');
    await modal.locator('button[type="submit"]').click();

    const row = page.locator('tbody tr', { hasText: 'e2e.subject@qa.invalid' }).first();
    await expect(row).toBeVisible();
    await row.locator('[title="View & Process Workflow"]').click();
    await expect(page.locator('.modal-backdrop')).toContainText('Identity Verify');
    await page.locator('.modal-backdrop .btn-close').click();
  });

  test('DPIA / PIA create, submit for review, and approve', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'PIA/DPIA' }).click();
    await page.locator('button', { hasText: 'Initiate DPIA' }).click();
    const modalForm = page.locator('form').last();
    await modalForm.locator('input[type="text"]').first().fill('E2E Analytics DPIA');
    await modalForm.locator('textarea').fill('Assessment of analytics tracking');
    await modalForm.locator('button[type="submit"]').click();

    const row = page.locator('tbody tr', { hasText: 'E2E Analytics DPIA' }).first();
    await expect(row).toBeVisible();
    await row.locator('button', { hasText: 'Submit Review' }).click();
    await expect(row).toContainText('IN_REVIEW');
    await row.locator('button', { hasText: 'Approve' }).click();
    await expect(row).toContainText('APPROVED');
  });

  test('Cookie Management register cookie and check CookieConsentBanner submission & persistence', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Cookie' }).click();

    // Register cookie
    await page.locator('button', { hasText: 'Register Cookie' }).click();
    const modalForm = page.locator('form').last();
    await modalForm.locator('input').nth(0).fill('_e2e_cookie');
    await modalForm.locator('input').nth(1).fill('qa.trustsphere.invalid');
    await modalForm.locator('button[type="submit"]').click();
    await expect(page.locator('tbody tr', { hasText: '_e2e_cookie' })).toBeVisible();

    // Test Cookie Banner Accept All -> verify API succeeds AND persists across refresh (BUG-005!)
    const respPromise = page.waitForResponse((r) => r.url().includes('/api/cookies/consent'));
    await page.locator('button', { hasText: 'Accept All' }).click();
    const consentResp = await respPromise;
    expect(consentResp.status()).toBe(201);
    await expect(page.getByTestId('cookie-consent-saved')).toBeVisible();

    await page.reload();
    await page.locator('header nav button', { hasText: 'Cookie' }).click();
    await expect(page.getByTestId('cookie-consent-saved')).toBeVisible();
    await page.locator('button', { hasText: 'Customize Preferences' }).click();
    await expect(page.locator('label', { hasText: 'Analytics' }).locator('input')).toBeChecked();
  });

  test('RoPA create activity and verify persistence', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'RoPA' }).click();

    await page.locator('button', { hasText: 'New Processing Activity' }).click();
    const modalForm = page.locator('form').last();
    const textInputs = modalForm.locator('input[type="text"]');
    await textInputs.nth(0).fill('E2E Payroll Processing');
    await textInputs.nth(1).fill('QA Corp');
    await modalForm.locator('textarea').fill('Monthly payroll calculation');
    await modalForm.locator('button[type="submit"]').click();

    const row = page.locator('tbody tr', { hasText: 'E2E Payroll Processing' }).first();
    await expect(row).toBeVisible();
  });

  test('Data Mapping / Inventory register asset', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Data Mapping' }).click();

    await page.locator('button', { hasText: 'Register Data Asset' }).click();
    const modalForm = page.locator('form').last();
    const textInputs = modalForm.locator('input[type="text"]');
    await textInputs.nth(0).fill('E2E Customer Warehouse');
    await textInputs.nth(1).fill('PostgreSQL');
    await textInputs.nth(2).fill('ap-south-1');
    await modalForm.locator('button[type="submit"]').click();

    await expect(page.locator('tbody tr', { hasText: 'E2E Customer Warehouse' })).toBeVisible();
  });

  test('TPRM register vendor and run risk assessment', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'TPRM' }).click();

    await page.locator('button', { hasText: 'Register Vendor' }).click();
    const modalForm = page.locator('form').last();
    await modalForm.locator('input[type="text"]').first().fill('E2E Cloud Vendor');
    await modalForm.locator('input[type="email"]').fill('vendor@qa.invalid');
    await modalForm.locator('button[type="submit"]').click();

    const row = page.locator('tbody tr', { hasText: 'E2E Cloud Vendor' }).first();
    await expect(row).toBeVisible();
    await row.locator('button', { hasText: 'Assess' }).click();
    await page.locator('button', { hasText: 'Calculate & Submit Assessment' }).click();
    await expect(row).toBeVisible();
  });

  test('Privacy Incidents create and advance lifecycle stage', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Incidents' }).click();

    await page.locator('button', { hasText: 'Report Incident' }).click();
    const modalForm = page.locator('form').last();
    await modalForm.locator('input[type="text"]').first().fill('E2E Phishing Exposure');
    await modalForm.locator('textarea').fill('Simulated phishing exposure incident');
    await modalForm.locator('button[type="submit"]').click();

    const row = page.locator('tbody tr', { hasText: 'E2E Phishing Exposure' }).first();
    await expect(row).toBeVisible();
    await row.locator('button').first().click();
    await expect(row).not.toContainText('IDENTIFICATION');
  });
});
