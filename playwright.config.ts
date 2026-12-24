import { defineConfig, devices } from '@playwright/test';

/**
 * v1.0 browser gates: E2E smoke, axe (WCAG 2.1 AA) and i18n 5 viewports x 3 languages.
 * CI installs the bundled Chromium; locally set CHROME_PATH to reuse a system Chrome.
 */
const chromePath = process.env.CHROME_PATH;

export default defineConfig({
  testDir: './tests/e2e',
  // v1.1 online E2E needs a running Worker; it has its own config (playwright.online.config.ts).
  testIgnore: /(online|onlinev12)\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['json', { outputFile: 'reports/e2e-results.json' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:3000',
    ...devices['Desktop Chrome'],
    launchOptions: {
      executablePath: chromePath || undefined,
      channel: chromePath ? undefined : process.env.CI ? undefined : 'chrome',
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
      ],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    // Gate on the production artifact, not the dev server (docs/50).
    command: 'npm run build && npm run preview -- --port 3000 --strictPort',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
