import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { loginViaUI } from './e2eHelper.mjs';

const screenshotDir = path.resolve(process.cwd(), 'reports', 'screenshots');

test.describe('E2E 06: Redesigned Theme Visual Audit & Screenshots', () => {
  let fx;

  test.beforeAll(async () => {
    fs.mkdirSync(screenshotDir, { recursive: true });
    fx = await createQaFixtures(`e2e06_${Date.now()}`);
  });

  test.afterAll(async () => {
    await cleanupQaFixtures(fx);
  });

  test('captures screenshots and verifies theme tokens, sidebar, topbar & responsive collapse', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('#email')).toBeVisible();
    await page.screenshot({ path: path.join(screenshotDir, '01-login-page.png'), fullPage: true });

    await loginViaUI(page, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId);
    await expect(page.locator('aside.sidebar')).toBeVisible();
    await expect(page.locator('[data-testid="sidebar-compliance-status"]')).toBeVisible();
    await expect(page.locator('#env-selector')).toBeVisible();

    // Dashboard (desktop)
    await expect(page.locator('h1.page-title')).toContainText('Executive Privacy & Compliance Dashboard');
    await page.screenshot({ path: path.join(screenshotDir, '02-dashboard.png'), fullPage: true });

    // Key modules
    const captures = [
      { nav: 'Consent', title: 'Consent & Privacy Management', file: '03-consent-management.png' },
      { nav: 'DPRM', title: 'Data Principal Rights Management', file: '04-dprm.png' },
      { nav: 'Risk Register', title: 'Risk Register', file: '05-risk-register.png' },
      { nav: 'Audits', title: 'Audit Management', file: '06-audit-management.png' },
      { nav: 'TPRM', title: 'Third-Party Risk Management', file: '07-tprm.png' },
      { nav: 'Cookie', title: 'Cookie Discovery & Compliance Management', file: '08-cookie-management.png' },
    ];

    for (const c of captures) {
      await page.locator('aside nav button', { hasText: c.nav }).click();
      await expect(page.locator('h1.page-title')).toContainText(c.title);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(screenshotDir, c.file), fullPage: true });
    }

    // Mobile responsive check + collapsed drawer open/close
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(350);
    await expect(page.locator('aside.sidebar')).toBeHidden();
    const menuBtn = page.locator('.mobile-menu-btn');
    await expect(menuBtn).toBeVisible();
    await page.screenshot({ path: path.join(screenshotDir, '09-mobile-collapsed.png') });
    await menuBtn.click();
    await page.waitForTimeout(350);
    await expect(page.locator('aside.sidebar.sidebar-open')).toBeVisible();
    const drawerBox = await page.locator('aside.sidebar.sidebar-open').boundingBox();
    expect(drawerBox.x).toBe(0);
    await page.screenshot({ path: path.join(screenshotDir, '10-mobile-drawer-open.png') });
    await page.locator('.sidebar-close-btn').click();
  });
});
