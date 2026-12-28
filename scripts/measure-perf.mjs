/**
 * v1.0 measurement evidence for docs/50 quality goals 1, 2 and 9.
 * Runs against the production preview build in headless Chrome.
 * NOTE: a headless software-WebGL container is NOT the reference device matrix
 * in docs/50; numbers here are an reproducible lower-bound proxy, not a pass
 * of the on-device 30/60 fps gate.
 *
 * Informational only: the CI step is best-effort. If a phase fails (UI drift,
 * slow runner, missing browser) the script records the failure in
 * reports/perf-measurement.json, emits a ::warning:: annotation and exits 0 so
 * this proxy never marks the workflow run as failed.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const URL = 'http://127.0.0.1:4173/';
const ENTER_BUTTON = /Vào chơi|Enter|Войти/;
const IS_WINDOWS = process.platform === 'win32';
const server = spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1', '--port', '4173'], {
  stdio: 'ignore',
  detached: false,
  // npm is a .cmd shim on Windows; without a shell spawn fails with ENOENT.
  shell: IS_WINDOWS,
});
// A missing npm binary surfaces as a waitForServer() timeout instead of an
// unhandled 'error' event on the child process.
server.on('error', () => {});

function stopServer() {
  if (server.pid === undefined) return;
  if (IS_WINDOWS) {
    // SIGTERM does not reach the vite preview grandchild through the .cmd shim.
    spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' }).on('error', () => {});
  } else {
    server.kill('SIGTERM');
  }
}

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

function writeReport(result) {
  try {
    mkdirSync('reports', { recursive: true });
    writeFileSync('reports/perf-measurement.json', `${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    console.log(`measure:perf could not write reports/perf-measurement.json: ${error?.message ?? error}`);
  }
}

let phase = 'preview-server';
let browser;
try {
  await waitForServer();
  phase = 'browser-launch';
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

  phase = 'boot-dialog';
  const start = Date.now();
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  // Target the boot screen by test id: once it auto-dismisses (5.6 s fallback)
  // the first-run onboarding modal (DIA-17) is also role="dialog" and a bare
  // getByRole('dialog') selector would mistake it for the boot dialog.
  const boot = page.getByTestId('boot-screen');
  // TTI proxy: the boot dialog's Enter button is the first interactive control.
  await boot.getByRole('button', { name: ENTER_BUTTON }).waitFor({ state: 'visible', timeout: 60_000 });
  const readyToInteractMs = Date.now() - start;

  phase = 'home-screen';
  await page.locator('[data-start="true"]').first().waitFor({ state: 'visible', timeout: 60_000 });
  const homeReadyMs = Date.now() - start;

  // docs/50 quality goal 9: WCAG 2.1 AA color contrast on the first frame.
  phase = 'contrast';
  const axe = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  const contrastViolations = axe.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => n.target.join(' ')),
  }));

  // docs/50 quality goal 2: frame pacing proxy on the bot match screen.
  phase = 'dismiss-dialogs';
  // The boot timer may already have dismissed the dialog (or be mid-leave, where
  // it is pointer-events:none), so the click is best-effort with a short cap.
  if (await boot.isVisible().catch(() => false)) {
    await boot
      .getByRole('button', { name: ENTER_BUTTON })
      .click({ timeout: 2_000 })
      .catch(() => {});
  }
  // A fresh profile opens the DIA-17 onboarding guide after the boot screen;
  // skip it the way tests/e2e/helpers.ts does (DOM click: software WebGL stalls
  // Playwright's pointer stability checks).
  const onboarding = page.getByTestId('onboarding-modal');
  await onboarding.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await onboarding.isVisible().catch(() => false)) {
    await page
      .getByTestId('onboarding-skip')
      .evaluate((el) => el.click())
      .catch(() => {});
    await onboarding.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});
  }

  phase = 'start-match';
  await page.locator('[data-start="true"]').first().click();
  await page.locator('[data-start="true"]').first().click();
  await page.getByRole('button', { name: /^Bắt đầu$|^Start match$|^Начать$/ }).first().click();
  await page.getByRole('button', { name: /Tung xúc xắc|Roll dice|Бросить кости/ }).first().waitFor({
    state: 'visible',
    timeout: 30_000,
  });

  phase = 'frame-pacing';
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

  phase = 'report';
  const result = {
    ok: true,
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
  writeReport(result);
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  // Informational proxy: never fail the workflow. Record where it stopped so the
  // report file and the (yellow) workflow warning explain a skipped measurement.
  const message = error instanceof Error ? error.message : String(error);
  writeReport({ ok: false, measuredAt: new Date().toISOString(), failedPhase: phase, error: message });
  console.log(`::warning title=measure:perf::informational proxy skipped at phase "${phase}": ${message.split('\n')[0]}`);
  console.log(message);
} finally {
  await browser?.close();
  stopServer();
}
