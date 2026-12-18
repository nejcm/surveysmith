import { defineConfig } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 4173);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e',
  testMatch: '*.e2e.ts',
  testIgnore: '**/example.e2e.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 45_000,
  expect: {
    timeout: 5_000,
    toMatchAriaSnapshot: { pathTemplate: '{testDir}/__snapshots__/{arg}{ext}' },
  },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'bun e2e/server.ts',
    url: `${baseURL}/packages/dom/demo/`,
    reuseExistingServer: !process.env.CI,
    timeout: 15_000,
  },
  projects: [
    {
      name: 'chromium-320',
      use: { browserName: 'chromium', viewport: { width: 320, height: 640 } },
    },
    {
      name: 'chromium-375',
      use: {
        browserName: 'chromium',
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'chromium-desktop',
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'chromium-zoom-200',
      use: {
        browserName: 'chromium',
        viewport: { width: 160, height: 320 },
        deviceScaleFactor: 2,
      },
    },
    {
      name: 'firefox-320',
      use: { browserName: 'firefox', viewport: { width: 320, height: 640 } },
    },
    {
      name: 'firefox-375',
      use: { browserName: 'firefox', viewport: { width: 375, height: 812 } },
    },
    {
      name: 'firefox-desktop',
      use: { browserName: 'firefox', viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'webkit-320',
      use: { browserName: 'webkit', viewport: { width: 320, height: 640 } },
    },
    {
      name: 'webkit-375',
      use: { browserName: 'webkit', viewport: { width: 375, height: 812 } },
    },
    {
      name: 'webkit-desktop',
      use: { browserName: 'webkit', viewport: { width: 1280, height: 800 } },
    },
  ],
});
