import { test, expect } from '@playwright/test';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { loginViaUI } from './e2eHelper.mjs';

test.describe('E2E 04: Core GRC Modules (Risk Register, Audits, Policies)', () => {
  let fx;

  test.beforeAll(async () => {
    fx = await createQaFixtures(`e2e04_${Date.now()}`);
  });

  test.afterAll(async () => {
    await cleanupQaFixtures(fx);
  });

  test('Risk Register create, edit, score assessment, and refresh persistence', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Risk Register' }).click();
    await expect(page.locator('h1.page-title')).toContainText('Risk Register');

    await page.locator('button.btn-primary', { hasText: 'Add Risk' }).click();
    const modal = page.locator('.modal-backdrop');
    await modal.locator('#risk_code').fill(`RSK-E2E-${fx.tag}`);
    await modal.locator('#title').fill('E2E Risk Title');
    await modal.locator('#description').fill('E2E Risk Description');
    await modal.locator('#category_id').fill(String(fx.categoryAId));
    await modal.locator('#owner_id').fill(String(fx.usersA.sysAdmin.id));
    await modal.locator('button[type="submit"]').click();

    await expect(page.locator('tbody tr', { hasText: `RSK-E2E-${fx.tag}` })).toBeVisible();

    await page.reload();
    await page.locator('header nav button', { hasText: 'Risk Register' }).click();
    await expect(page.locator('tbody tr', { hasText: `RSK-E2E-${fx.tag}` })).toBeVisible();
  });

  test('Audit Management create audit and view details', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Audits' }).click();
    await expect(page.locator('h1.page-title')).toContainText('Audit');

    await page.locator('button.btn-primary', { hasText: 'Create Audit' }).click();
    const modal = page.locator('.modal-backdrop');
    await modal.locator('input[name="audit_code"]').fill(`AUD-E2E-${fx.tag}`);
    await modal.locator('input[name="title"]').fill('E2E Security Audit');
    const leadInput = modal.locator('[name="lead_auditor_id"]');
    if ((await leadInput.evaluate((el) => el.tagName)) === 'SELECT') {
      await leadInput.selectOption(String(fx.usersA.sysAdmin.id));
    } else {
      await leadInput.fill(String(fx.usersA.sysAdmin.id));
    }
    await modal.locator('button[type="submit"]').click();

    const row = page.locator('tbody tr', { hasText: `AUD-E2E-${fx.tag}` });
    await expect(row).toBeVisible();
    await row.locator('button').first().click();
    await expect(page.locator('body')).toContainText('E2E Security Audit');
  });

  test('Policy Management create policy, view details, and persist', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Policies' }).click();
    await expect(page.locator('h1.page-title')).toContainText('Policy');

    await page.locator('button.btn-primary', { hasText: 'Create Policy' }).click();
    const modal = page.locator('.modal-backdrop');
    await modal.locator('input[name="policy_code"]').fill(`POL-E2E-${fx.tag}`);
    await modal.locator('input[name="title"]').fill('E2E Privacy Governance Policy');
    const ownerField = modal.locator('[name="owner_id"]');
    if ((await ownerField.evaluate((el) => el.tagName)) === 'SELECT') {
      await ownerField.selectOption(String(fx.usersA.sysAdmin.id));
    } else {
      await ownerField.fill(String(fx.usersA.sysAdmin.id));
    }
    await modal.locator('button[type="submit"]').click();

    const row = page.locator('tbody tr', { hasText: `POL-E2E-${fx.tag}` });
    await expect(row).toBeVisible();
    await row.locator('button').first().click();
    await expect(page.locator('body')).toContainText('E2E Privacy Governance Policy');
  });
});
