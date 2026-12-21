/**
 * v1.0 measurement evidence for docs/50 quality goals 1, 2 and 9.
 * Runs against the production preview build in headless Chrome.
 * NOTE: a headless software-WebGL container is NOT the reference device matrix
 * in docs/50; numbers here are an reproducible lower-bound proxy, not a pass
 * of the on-device 30/60 fps gate.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const URL = 'http://127.0.0.1:4173/';
const server = spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1', '--port', '4173'], {
  stdio: 'ignore',
  detached: false,
});

async function waitForServer(deadlineMs = 60_000) {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(URL);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('preview server did not start');
}

let browser;
try {
  await waitForServer();
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  // docs/50 quality goal 1: TTI on a throttled 4G-like link.
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1_600_000 / 8) * 0.9,
    uploadThroughput: (750_000 / 8) * 0.9,
  });

  const start = Date.now();
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  // TTI proxy: the boot dialog's Enter button is the first interactive control.
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Vào chơi|Enter|Войти/ })
    .waitFor({ state: 'visible', timeout: 60_000 });
  const readyToInteractMs = Date.now() - start;
  await page.locator('[data-start="true"]').first().waitFor({ state: 'visible', timeout: 60_000 });
  const homeReadyMs = Date.now() - start;

  // docs/50 quality goal 9: WCAG 2.1 AA color contrast on the first frame.
  const axe = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  const contrastViolations = axe.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => n.target.join(' ')),
  }));

  // docs/50 quality goal 2: frame pacing proxy on the bot match screen.
  // Under throttling the boot dialog may already have auto-dismissed (5.6s fallback).
  const boot = page.getByRole('dialog');
  if (await boot.isVisible()) {
    await boot.getByRole('button', { name: /Vào chơi|Enter|Войти/ }).click();
  }
  await page.locator('[data-start="true"]').first().click();
  await page.locator('[data-start="true"]').first().click();
  await page.getByRole('button', { name: /^Bắt đầu$|^Start match$|^Начать$/ }).first().click();
  await page.getByRole('button', { name: /Tung xúc xắc|Roll dice|Бросить кости/ }).first().waitFor({
    state: 'visible',
    timeout: 30_000,
  });
  const fps = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let frames = 0;
        const t0 = performance.now();
        function tick(t) {
          frames += 1;
          if (t - t0 < 3000) requestAnimationFrame(tick);
          else resolve(Math.round((frames / ((t - t0) / 1000)) * 10) / 10);
        }
        requestAnimationFrame(tick);
      })
  );

  const result = {
    measuredAt: new Date().toISOString(),
    environment: 'headless Chrome 156, Linux container, software WebGL (SwiftShader), 4G-like throttle',
    notReferenceDevice: true,
    readyToInteractMs,
    homeReadyMs,
    fpsSoftwareWebGL: fps,
    colorContrastViolations: contrastViolations,
    gates: {
      ttiProxyUnder3000ms: readyToInteractMs <= 3000,
      homeIncludesBootSplash: homeReadyMs,
      onDeviceFpsGate: 'not measurable in this environment',
      wcagAAColorContrast: contrastViolations.length === 0,
    },
  };
  mkdirSync('reports', { recursive: true });
  writeFileSync('reports/perf-measurement.json', `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
