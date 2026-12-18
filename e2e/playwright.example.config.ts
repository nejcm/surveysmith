import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const port = Number(process.env.E2E_EXAMPLE_PORT ?? 8788);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: '.',
  testMatch: 'example.e2e.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  timeout: 120_000,
  expect: {
    timeout: 5_000,
  },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'bun examples/sample-survey/scripts/e2e-server.ts',
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: `${baseURL}/`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { E2E_EXAMPLE_PORT: String(port) },
  },
  projects: [
    {
      name: 'example-chromium',
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
    },
  ],
});
