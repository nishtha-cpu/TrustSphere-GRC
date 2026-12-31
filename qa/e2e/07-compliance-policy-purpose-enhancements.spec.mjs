import { test, expect } from '@playwright/test';
import path from 'node:path';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { loginViaUI } from './e2eHelper.mjs';

const SCREENSHOT_DIR = path.resolve('reports/screenshots');

test.describe('E2E 07: Compliance Automation, Policy Workflow & Redesigned Purpose Form', () => {
  let fx;

  test.beforeAll(async () => {
    fx = await createQaFixtures(`e2e07_${Date.now()}`);
  });

  test.afterAll(async () => {
    await cleanupQaFixtures(fx);
  });

  test('Redesigned Processing Purpose Form creates purpose with category chips & persists', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('aside nav button', { hasText: 'Consent' }).click();
    await expect(page.locator('h1.page-title')).toContainText('Consent & Privacy Management');

    await page.locator('button', { hasText: 'Create Purpose' }).click();
    const modal = page.locator('.modal-backdrop');
    await expect(modal.locator('.form-section-heading').first()).toContainText('Identity & Lawful Basis');

    // Select a Personal Data Category chip before saving
    await modal.locator('.category-chip', { hasText: 'Contact Details' }).click();
    await modal.locator('input').nth(0).fill(`PURP-QA-${fx.tag}`);
    await modal.locator('input').nth(1).fill('DPDP Notice Purpose');
    await modal.locator('select').nth(0).selectOption('CONSENT');
    await modal.locator('textarea').fill('Collect consent for DPDP service communications.');

    await modal.locator('.modal-card').evaluate((el) => { el.scrollTop = 0; });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'purpose-form-redesigned.png') });
    await modal.locator('button[type="submit"]').click();

    await expect(page.locator('tbody tr', { hasText: `PURP-QA-${fx.tag}` })).toBeVisible();
  });

  test('Complete Policy Management workflow: dashboard KPIs, upload doc, version compare, submit -> review -> approve -> publish', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('aside nav button', { hasText: 'Policies' }).click();
    await expect(page.locator('[data-testid="policy-dashboard-kpis"]')).toBeVisible();

    await page.locator('button.btn-primary', { hasText: '+ Create Policy' }).click();
    const modal = page.locator('.modal-backdrop');
    await modal.locator('input[name="policy_code"]').fill(`POL-E2E7-${fx.tag}`);
    await modal.locator('input[name="title"]').fill('E2E Full Workflow Policy');
    await modal.locator('button[type="submit"]').click();

    const row = page.locator('tbody tr', { hasText: `POL-E2E7-${fx.tag}` });
    await expect(row).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'policy-dashboard-after.png') });

    await row.locator('button', { hasText: 'View' }).click();
    await expect(page.locator('[data-testid="policy-workflow-stepper"]')).toBeVisible();

    // Create 2 versions and test version comparison diff viewer
    await page.locator('.tab-btn', { hasText: 'Versions & Compare' }).click();
    await page.locator('button.btn-primary', { hasText: '+ Add New Version' }).click();
    await page.locator('#pv_version_number').fill('1');
    await page.locator('#pv_version_label').fill('Initial Release');
    await page.locator('#pv_content').fill('Clause 1: Standard Privacy Protection');
    await page.locator('.modal-backdrop button[type="submit"]').click();
    await expect(page.locator('body')).toContainText('Initial Release');

    await page.locator('button.btn-primary', { hasText: '+ Add New Version' }).click();
    await page.locator('#pv_version_number').fill('2');
    await page.locator('#pv_version_label').fill('DPDP Revision');
    await page.locator('#pv_content').fill('Clause 1: Standard Privacy Protection\nClause 2: Explicit Data Principal Consent');
    await page.locator('.modal-backdrop button[type="submit"]').click();
    await expect(page.locator('body')).toContainText('DPDP Revision');

    const compareSelects = page.locator('#compare-left-ver, #compare-right-ver');
    await compareSelects.nth(0).selectOption({ index: 2 });
    await compareSelects.nth(1).selectOption({ index: 1 });
    await expect(page.locator('[data-testid="version-diff-viewer"]')).toBeVisible();

    // Upload PDF Document
    await page.locator('.tab-btn', { hasText: 'Policy Documents' }).click();
    await page.locator('#policy-doc-file').setInputFiles({
      name: 'enterprise-policy.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%E2E Uploaded Policy File\n%%EOF'),
    });
    await page.locator('[data-testid="policy-documents-section"] button[type="submit"]').click();
    await expect(page.locator('[data-testid="policy-documents-section"]')).toContainText('enterprise-policy.pdf');

    // Execute Approval Workflow: Submit -> Start Review -> Approve -> Publish
    await page.locator('button.btn-primary', { hasText: 'Submit for Review' }).click();
    await page.locator('.modal-backdrop button[type="submit"]').click();
    await expect(page.locator('.workflow-step.active')).toContainText('Submitted');

    await page.locator('button', { hasText: 'Start Review' }).click();
    await page.locator('.modal-backdrop button[type="submit"]').click();
    await expect(page.locator('.workflow-step.active')).toContainText('Under Review');

    await page.locator('button', { hasText: 'Approve Policy' }).click();
    await page.locator('#wf-comments').fill('Approved for tenant compliance');
    await page.locator('.modal-backdrop button[type="submit"]').click();
    await expect(page.locator('.workflow-step.active')).toContainText('Approved');

    await page.locator('button', { hasText: 'Publish Policy' }).click();
    await page.locator('.modal-backdrop button[type="submit"]').click();
    await expect(page.locator('.workflow-step.active')).toContainText('Published');

    await page.locator('.tab-btn', { hasText: 'Audit History' }).click();
    await expect(page.locator('[data-testid="policy-audit-history"]')).toContainText('PUBLISHED');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'policy-details-workflow.png') });
  });

  test('Automated Compliance Hub initializes DPDP controls, evaluates rules, uploads evidence & checks mobile viewport', async ({ page }) => {
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('aside nav button', { hasText: 'Compliance' }).click();
    await expect(page.locator('h1.page-title')).toContainText('Automated Compliance & DPDP Readiness');

    await page.locator('button', { hasText: 'Initialize DPDP Controls' }).click();
    await expect(page.locator('.alert-success')).toContainText('Evaluated', { timeout: 10000 }).catch(async () => {
      await expect(page.locator('.alert-success')).toContainText('DPDP controls');
    });

    await page.locator('button.tab-btn', { hasText: 'Controls & Mapping' }).click();
    await expect(page.locator('tbody')).toContainText('DPDP-POL-01');

    await page.locator('button.tab-btn', { hasText: 'Evidence Vault' }).click();
    await page.locator('#ev-title').fill('QA SOC2 Bridge Report');
    await page.locator('#ev-file').setInputFiles({
      name: 'soc2-attestation.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Verified control evidence file'),
    });
    await page.locator('button[type="submit"]', { hasText: 'Save Evidence to Vault' }).click();
    await expect(page.locator('tbody')).toContainText('QA SOC2 Bridge Report');

    await page.locator('button.tab-btn', { hasText: 'DPDP Readiness' }).click();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'compliance-automation-dpdp.png'), fullPage: true });

    // Mobile responsiveness check (390px)
    await page.setViewportSize({ width: 390, height: 844 });
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
    expect(hasOverflow).toBe(false);
  });
});
