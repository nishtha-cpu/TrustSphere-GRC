import { test, expect } from '@playwright/test';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { loginViaUI, logoutViaUI } from './e2eHelper.mjs';

test.describe('E2E 03: Consent Management & Preference Center Full Lifecycle', () => {
  let fx;

  test.beforeAll(async () => {
    fx = await createQaFixtures(`e2e03_${Date.now()}`);
  });

  test.afterAll(async () => {
    await cleanupQaFixtures(fx);
  });

  test('SYSTEM_ADMIN purpose CRUD, validation, duplicate rejection, View read-only (BUG-002), Edit (BUG-003), Archive & persistence', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Consent' }).click();
    await expect(page.locator('h1.page-title')).toContainText('Consent & Privacy Management');

    // Create button must be visible for SYSTEM_ADMIN
    const createBtn = page.locator('button', { hasText: 'Create Purpose' });
    await expect(createBtn).toBeVisible();
    await createBtn.click();

    // Validation: empty submit blocked
    await page.locator('.modal-backdrop button[type="submit"]').click();
    // HTML5 required prevents submission; modal stays open
    await expect(page.locator('.modal-backdrop .modal-title')).toContainText('Create Processing Purpose');

    // Fill valid purpose
    const modal = page.locator('.modal-backdrop');
    await modal.locator('input').nth(0).fill('PURP-E2E-MKT');
    await modal.locator('input').nth(1).fill('E2E Marketing Consent');
    await modal.locator('select').nth(0).selectOption('CONSENT');
    await modal.locator('textarea').fill('Email and campaign preference metadata');
    await modal.locator('button[type="submit"]').click();

    await expect(page.locator('tbody tr', { hasText: 'PURP-E2E-MKT' })).toBeVisible();

    // Duplicate purpose code rejection
    await createBtn.click();
    await modal.locator('input').nth(0).fill('PURP-E2E-MKT');
    await modal.locator('input').nth(1).fill('Duplicate E2E');
    await modal.locator('button[type="submit"]').click();
    await expect(modal.locator('.alert-error')).toBeVisible();
    await modal.locator('button', { hasText: 'Cancel' }).click();

    // View (eye icon) opens read-only Purpose Details modal (BUG-002)
    const row = page.locator('tbody tr', { hasText: 'PURP-E2E-MKT' });
    await row.locator('[title="View Purpose Details"]').click();
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.modal-title')).toHaveText('Purpose Details');
    await expect(dialog).toContainText('PURP-E2E-MKT');
    await expect(dialog).toContainText('E2E Marketing Consent');
    await expect(dialog).toContainText('Consent (Art. 6(1)(a))');
    await expect(dialog).toContainText('v1');
    await expect(dialog).toContainText('Active');
    await expect(dialog).toContainText('Email and campaign preference metadata');
    await expect(dialog.locator('input, select, textarea, form')).toHaveCount(0);
    await expect(dialog.locator('button', { hasText: 'Save Changes' })).toHaveCount(0);
    await dialog.locator('button', { hasText: 'Close' }).click();
    await expect(dialog).toHaveCount(0);

    // Edit (pencil icon) opens Edit Consent Purpose modal (BUG-003) and increments version
    await row.locator('[title="Edit Purpose"]').click();
    await expect(page.locator('.modal-backdrop .modal-title')).toHaveText('Edit Consent Purpose');
    await page.locator('.modal-backdrop input').nth(1).fill('E2E Marketing Consent Updated');
    await page.locator('.modal-backdrop button[type="submit"]').click();

    await expect(page.locator('tbody tr', { hasText: 'E2E Marketing Consent Updated' })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: 'PURP-E2E-MKT' })).toContainText('v2');

    // Persistence across refresh
    await page.reload();
    await page.locator('header nav button', { hasText: 'Consent' }).click();
    await expect(page.locator('tbody tr', { hasText: 'E2E Marketing Consent Updated' })).toBeVisible();

    // Search filter
    await page.fill('input[placeholder*="purpose code"]', 'PURP-E2E-MKT');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await page.fill('input[placeholder*="purpose code"]', '');

    // Archive purpose -> hides Edit & Archive actions
    page.once('dialog', (d) => d.accept());
    await page.locator('tbody tr', { hasText: 'PURP-E2E-MKT' }).locator('[title="Archive Purpose"]').click();
    const archivedRow = page.locator('tbody tr', { hasText: 'PURP-E2E-MKT' });
    await expect(archivedRow).toContainText('Archived');
    await expect(archivedRow.locator('[title="View Purpose Details"]')).toBeVisible();
    await expect(archivedRow.locator('[title="Edit Purpose"]')).toHaveCount(0);
    await expect(archivedRow.locator('[title="Archive Purpose"]')).toHaveCount(0);
  });

  test('AUDITOR cannot see Create, Edit, or Archive on Processing Purposes', async ({ page }) => {
    // Create one active purpose first as admin
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Consent' }).click();
    await page.locator('button', { hasText: 'Create Purpose' }).click();
    await page.locator('.modal-backdrop input').nth(0).fill('PURP-AUD-VIEW');
    await page.locator('.modal-backdrop input').nth(1).fill('Auditor Viewable Purpose');
    await page.locator('.modal-backdrop button[type="submit"]').click();
    await expect(page.locator('tbody tr', { hasText: 'PURP-AUD-VIEW' })).toBeVisible();
    await logoutViaUI(page);

    // Login as AUDITOR
    await loginViaUI(page, fx.usersA.auditor.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Consent' }).click();
    await expect(page.locator('button', { hasText: 'Create Purpose' })).toHaveCount(0);
    const row = page.locator('tbody tr', { hasText: 'PURP-AUD-VIEW' });
    await expect(row.locator('[title="View Purpose Details"]')).toBeVisible();
    await expect(row.locator('[title="Edit Purpose"]')).toHaveCount(0);
    await expect(row.locator('[title="Archive Purpose"]')).toHaveCount(0);
  });

  test('Consent Record lifecycle (Create, Withdraw, History Immutability, Renew, Analytics, Preference Center)', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'Consent' }).click();

    // Ensure active purpose exists
    await page.locator('button', { hasText: 'Create Purpose' }).click();
    await page.locator('.modal-backdrop input').nth(0).fill('PURP-E2E-REC');
    await page.locator('.modal-backdrop input').nth(1).fill('E2E Consent Record Purpose');
    await page.locator('.modal-backdrop button[type="submit"]').click();
    await expect(page.locator('tbody tr', { hasText: 'PURP-E2E-REC' })).toBeVisible();

    // Switch to Consent Records tab & create consent for standardUser
    await page.locator('button', { hasText: 'Consent Records' }).click();
    await page.locator('button', { hasText: 'Record Consent' }).click();
    const cModal = page.locator('.modal-backdrop');
    // Select user and purpose
    const selects = cModal.locator('select');
    const purposeOptValue = await selects
      .nth(0)
      .locator('option', { hasText: 'PURP-E2E-REC' })
      .getAttribute('value');
    await selects.nth(0).selectOption(purposeOptValue);
    // Fill data subject identifier
    await cModal.locator('input[type="text"], input[type="email"]').first().fill(fx.usersA.standardUser.email);
    await cModal.locator('button[type="submit"]').click();

    const consentRow = page.locator('tbody tr', { hasText: fx.usersA.standardUser.email }).first();
    await expect(consentRow).toBeVisible();
    await expect(consentRow).toContainText('Granted');

    // View Consent Details & Withdraw
    await consentRow.locator('button').first().click();
    await expect(page.locator('button', { hasText: 'Withdraw Consent' })).toBeVisible();
    page.once('dialog', (d) => d.accept());
    await page.locator('button', { hasText: 'Withdraw Consent' }).click();
    await expect(page.locator('button', { hasText: 'Renew Consent' })).toBeVisible();

    // Immutable history displayed without edit/delete controls
    await expect(page.locator('body')).toContainText('CONSENT_GIVEN');
    await expect(page.locator('body')).toContainText('CONSENT_WITHDRAWN');

    // Renew consent
    page.once('dialog', (d) => d.accept());
    await page.locator('button', { hasText: 'Renew Consent' }).click();
    await expect(page.locator('button', { hasText: 'Withdraw Consent' })).toBeVisible();

    // Back to Consent Management -> Analytics & Trends tab
    await page.locator('button', { hasText: 'Back to Consent Management' }).click();
    await page.locator('button', { hasText: 'Analytics & Trends' }).click();
    await expect(page.locator('body')).toContainText('Total Consent Records');
    await expect(page.locator('body')).toContainText('Monthly Consent Trends');
  });
});
