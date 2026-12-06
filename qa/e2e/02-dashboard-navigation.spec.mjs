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

  test('navigates across all 13 header views without uncaught runtime errors', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);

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
      await page.locator('header nav button', { hasText: item.label }).click();
      await expect(page.locator('h1.page-title')).toContainText(item.expectedHeading);
    }

    expect(pageErrors).toEqual([]);
  });
});
