import { defineConfig } from '@playwright/test';

const UI_PORT = Number(process.env.QA_UI_PORT || 5179);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ['list'],
    ['json', { outputFile: './results/playwright-results.json' }],
  ],
  use: {
    baseURL: `http://127.0.0.1:${UI_PORT}`,
    channel: 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
    actionTimeout: 10_000,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node server-harness.mjs',
    url: `http://127.0.0.1:${UI_PORT}`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
