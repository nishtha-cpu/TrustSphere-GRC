import { test, expect } from '@playwright/test';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { loginViaUI } from './e2eHelper.mjs';

test.describe('E2E 02: Dashboard & Full Module Navigation', () => {
  let fx;

  test.beforeAll(async () => {
    fx = await createQaFixtures(`e2e02_${Date.now()}`);
  });

  test.afterAll(async () => {
    await cleanupQaFixtures(fx);
  });

  test('navigates across all 13 header views without uncaught runtime errors and shows No data on empty tenant KPIs (BUG-UAT-02)', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);

    // BUG-UAT-02: Fresh empty tenant must show explicit "No data available" instead of fabricated 85%/90%/80 defaults
    await expect(page.getByTestId('kpi-privacy-score')).toContainText('No data');
    await expect(page.getByTestId('kpi-dpdp-score')).toContainText('No data');
    await expect(page.getByTestId('kpi-vendor-score')).toContainText('No data');

    const navChecks = [
      { label: 'Dashboard', expectedHeading: 'Executive Privacy & Compliance Dashboard' },
      { label: 'Risk Register', expectedHeading: 'Risk Register' },
      { label: 'Audits', expectedHeading: 'Audit' },
      { label: 'Policies', expectedHeading: 'Policy' },
      { label: 'Consent', expectedHeading: 'Consent & Privacy Management' },
      { label: 'DPRM', expectedHeading: 'Data Principal' },
      { label: 'PIA/DPIA', expectedHeading: 'DPIA' },
      { label: 'Cookie', expectedHeading: 'Cookie' },
      { label: 'RoPA', expectedHeading: 'RoPA' },
      { label: 'Data Mapping', expectedHeading: 'Data' },
      { label: 'TPRM', expectedHeading: 'Third-Party' },
      { label: 'Incidents', expectedHeading: 'Incident' },
      { label: 'Preference Center', expectedHeading: 'Preference' },
    ];

    for (const item of navChecks) {
      await page.locator('aside nav button', { hasText: item.label }).click();
      await expect(page.locator('h1.page-title')).toContainText(item.expectedHeading);
    }

    expect(pageErrors).toEqual([]);
  });

  test('standard USER lands on Preference Center, sees only Preference Center & TPRM nav items, and triggers zero 403 dashboard requests (BUG-UAT-01)', async ({ page }) => {
    const forbiddenResponses = [];
    page.on('response', (res) => {
      if (res.status() === 403) forbiddenResponses.push(res.url());
    });

    await loginViaUI(page, fx.usersA.standardUser.email, fx.password, fx.tenantAId);

    await expect(page.locator('h1.page-title')).toContainText('Privacy Preference Center');
    const navTexts = (await page.locator('aside nav button').allInnerTexts()).map((t) =>
      t.replace(/\s+/g, ' ').trim()
    );
    expect(navTexts).toEqual(['Preference Center', 'TPRM']);
    expect(forbiddenResponses).toEqual([]);
  });
});
