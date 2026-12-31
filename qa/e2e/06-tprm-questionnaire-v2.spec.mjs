import { test, expect } from '@playwright/test';
import path from 'node:path';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { loginViaUI, logoutViaUI } from './e2eHelper.mjs';

const SCREENSHOT_DIR = path.resolve('reports/screenshots');

test.describe('E2E 06: PrayogBharti Official TPRM Questionnaire V2.0 End-to-End', () => {
  let fx;

  test.beforeAll(async () => {
    fx = await createQaFixtures(`e2e_tprm_${Date.now()}`);
  });

  test.afterAll(async () => {
    await cleanupQaFixtures(fx);
  });

  test('Full lifecycle: Evaluator creates/shares V2.0 assessment, Vendor completes 109 questions & evidence, Evaluator rates & finalizes', async ({ page }) => {
    // 1. Internal Evaluator creates Vendor and launches PrayogBharti TPRA V2.0 Assessment
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'TPRM' }).click();
    await expect(page.locator('h1.page-title')).toContainText('Third-Party Risk Management');

    // Inspect Question Bank V2.0 first
    await page.locator('.tprm-tab-btn', { hasText: 'Question Bank' }).click();
    await expect(page.locator('[data-testid="tprm-question-bank"]')).toContainText('109 questions');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'tprm-v2-question-bank.png') });

    // Switch back to Vendor Directory, register vendor, launch TPRA V2.0
    await page.locator('.tprm-tab-btn', { hasText: 'Vendor Directory' }).click();
    await page.locator('button', { hasText: '+ Register Vendor' }).click();
    let modal = page.locator('.modal-backdrop');
    await modal.locator('input[type="text"]').first().fill('E2E PrayogBharti SaaS Vendor');
    await modal.locator('input[type="email"]').fill(fx.usersA.standardUser.email);
    await modal.locator('button[type="submit"]').click();
    await expect(page.locator('tbody tr', { hasText: 'E2E PrayogBharti SaaS Vendor' })).toBeVisible();

    await page.locator('button', { hasText: '+ Launch Questionnaire V2.0' }).click();
    modal = page.locator('.modal-backdrop');
    await modal.locator('input[type="text"]').first().fill('PrayogBharti LMS Portal');
    // Assign standardUser as vendor respondent via dropdown index 2
    const selects = modal.locator('select');
    await selects.nth(2).selectOption(String(fx.usersA.standardUser.id));
    await modal.locator('button[type="submit"]').click();

    await expect(page.locator('[data-testid="tprm-questionnaire-workspace"]')).toBeVisible();
    const assessHeading = await page.locator('h1.page-title').textContent();
    const assessMatch = /(TPRA-\d+)/.exec(assessHeading || '');
    const assessmentNumber = assessMatch ? assessMatch[1] : null;
    expect(assessmentNumber).toBeTruthy();

    await logoutViaUI(page);

    // 2. Vendor Respondent logs in -> lands on Vendor Portal -> opens assessment -> completes all 109 Qs + PDF evidence -> submits
    await loginViaUI(page, fx.usersA.standardUser.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'TPRM' }).click();
    await expect(page.locator('[data-testid="tprm-assessments-table"]')).toContainText(assessmentNumber);
    await page.locator('tbody tr', { hasText: assessmentNumber }).locator('button', { hasText: 'Fill Questionnaire' }).click();

    await expect(page.locator('[data-testid="tprm-questionnaire-workspace"]')).toBeVisible();
    // Vendor must NOT see Evaluator Review controls
    await expect(page.locator('[data-testid="evaluator-zone-q1"]')).toHaveCount(0);

    // Fill Q1 via visible UI + upload PDF evidence + save draft
    await page.locator('#q-status-1').selectOption('Yes');
    await page.locator('#q-resp-1').fill('ISO 27001 and DPDP controls active.');
    await page
      .locator('[data-question-number="1"] input[type="file"]')
      .setInputFiles({
        name: 'vendor-iso27001-cert.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n%Vendor ISO Cert\n%%EOF'),
      });
    await expect(page.locator('[data-question-number="1"]')).toContainText('vendor-iso27001-cert.pdf');

    await page.locator('button', { hasText: 'Save Draft' }).click();
    await expect(page.locator('body')).toContainText('Draft saved');

    // Fill all 109 questions cleanly through React controlled inputs + submit
    await page.evaluate(() => {
      const selects = document.querySelectorAll('select[id^="q-status-"]');
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      selects.forEach((sel) => {
        if (!sel.value) {
          const tracker = sel._valueTracker;
          if (tracker) tracker.setValue('');
          nativeSetter.call(sel, 'Yes');
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    });

    await expect(page.locator('body')).toContainText('109 / 109 Questions (100%)');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'tprm-v2-vendor-portal.png') });

    await page.locator('button', { hasText: 'Submit Assessment' }).click();
    await page.locator('.modal-backdrop button', { hasText: 'Confirm & Submit' }).click();
    await expect(page.locator('body')).toContainText('Assessment submitted successfully');

    await logoutViaUI(page);

    // 3. Evaluator logs back in -> reviews responses & evidence -> assigns risk rating + conclusion -> finalizes outcome
    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await page.locator('header nav button', { hasText: 'TPRM' }).click();
    await page.locator('.tprm-tab-btn', { hasText: 'Questionnaire Assessments' }).click();
    await page.locator('tbody tr', { hasText: assessmentNumber }).locator('button', { hasText: 'Open Workspace' }).click();

    await page.locator('button', { hasText: 'Start Evaluator Review' }).click();
    await expect(page.locator('body')).toContainText('Status: IN_REVIEW');

    await page.locator('#q-risk-1').selectOption('No Risk');
    await page.locator('#q-conc-1').fill('ISO 27001 certificate verified.');
    await page.locator('button', { hasText: 'Save Risk Ratings' }).click();
    await expect(page.locator('body')).toContainText('Evaluator risk ratings and conclusions saved');

    await page.locator('button', { hasText: 'Finalize Outcome' }).click();
    const finModal = page.locator('.modal-backdrop');
    await finModal.locator('select').nth(1).selectOption('Low');
    await finModal.locator('textarea').fill('Approved for onboarding with annual review.');
    await finModal.locator('button[type="submit"]').click();

    await expect(page.locator('body')).toContainText('Outcome: Low');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'tprm-v2-evaluator-review.png') });
  });
});
