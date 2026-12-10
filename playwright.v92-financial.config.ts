import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/v92-financial',
  testMatch: 'financial-acceptance.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL: process.env.V92_ACCEPTANCE_FRONTEND_URL ?? 'http://localhost:4201',
    browserName: 'chromium',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    ...devices['Desktop Chrome'],
  },
});
