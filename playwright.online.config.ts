import { defineConfig, devices } from '@playwright/test';

/**
 * Online E2E (v1.1): runs the Vite client with ONLINE_ENABLED against a locally
 * running Worker (`wrangler dev --local --port 8787 --var ALLOW_LOCALHOST_ORIGINS:true
 * --var E2E_RATE_LIMIT_RELAXED:true`).
 * The extra var is required because the page runs on http://127.0.0.1:3000 and loopback
 * origins are dev-only (req-sec-002). E2E_RATE_LIMIT_RELAXED raises the create/join ceilings
 * for this dev Worker only (DIA-181) so test-e2e-021 retries cannot exhaust the budget; it is
 * inert without ALLOW_LOCALHOST_ORIGINS. Start the Worker first:
 *   npx wrangler dev --local --port 8787 --var ALLOW_LOCALHOST_ORIGINS:true --var E2E_RATE_LIMIT_RELAXED:true
 * Then: npm run test:e2e:online
 */
const chromePath = process.env.CHROME_PATH;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: /(online|onlinev12)\.spec\.ts/,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['json', { outputFile: 'reports/e2e-online-results.json' }]],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    baseURL: 'http://127.0.0.1:3000',
    ...devices['Desktop Chrome'],
    launchOptions: {
      executablePath: chromePath || undefined,
      channel: chromePath ? undefined : process.env.CI ? undefined : 'chrome',
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: 'npm run dev -- --mode test',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
