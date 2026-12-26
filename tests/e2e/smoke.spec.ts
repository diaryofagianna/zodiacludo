import { expect, test, type Page } from '@playwright/test';
import { dismissOnboarding, enterHome, startBotMatch } from './helpers.ts';

const ROLL = /Tung xúc xắc|Roll dice|Бросить кости|Tung lại|Roll again|Бросить ещё/;
const DIE = /Xúc xắc \d|Die \d|Кость \d/;
const NO_MOVES = /Không có nước đi|No legal moves|Нет ходов/;
const SELECT_HORSE = /Chọn ngựa|Chạm ngựa để đi|Choose (a )?horse|Tap a piece to move|Выберите коня|Нажмите на фишку/;

const errorsByPage = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsByPage.set(page, errors);
  page.on('pageerror', (e) => errors.push(e.message));
});

test.afterEach(async ({ page }) => {
  const errors = errorsByPage.get(page) ?? [];
  expect(errors, `page errors: ${errors.join(' | ')}`).toEqual([]);
});

test('test-e2e-001 [req-cli-001][req-prod-001][ac-01] bot match starts without an account', async ({ page }) => {
  await enterHome(page);
  await startBotMatch(page);
  await expect(page.getByRole('button', { name: ROLL }).first()).toBeVisible();
  await expect(page.getByText(/0\/4|0 of 4|0 из 4/).first()).toBeVisible();
});

test('test-e2e-003 [req-prod-007][req-prod-009] first-run onboarding guide in 3 steps with guest-data notice, rules shortcut and persistence', async ({
  page,
}) => {
  // Fresh browser context: empty localStorage shows the guide once after boot.
  await page.goto('/');
  const boot = page.getByTestId('boot-screen');
  const home = page.locator('[data-start="true"]').first();
  await expect(boot.or(home)).toBeVisible({ timeout: 20_000 });
  if (await boot.isVisible().catch(() => false)) {
    // Escape on boot must dismiss only the boot screen, not onboarding underneath it.
    await page.keyboard.press('Escape');
  }
  await expect(boot).toHaveCount(0, { timeout: 15_000 });
  await expect(home).toBeVisible({ timeout: 15_000 });

  const onboarding = page.getByTestId('onboarding-modal');
  const stepLabel = page.getByTestId('onboarding-step');
  await expect(onboarding).toBeVisible({ timeout: 15_000 });
  await expect(stepLabel).toHaveText(/(Bước|Step|Шаг)\s*1\s*\/\s*3/);

  await page.getByTestId('onboarding-next').click();
  await expect(stepLabel).toHaveText(/(Bước|Step|Шаг)\s*2\s*\/\s*3/);
  await page.getByTestId('onboarding-next').click();
  await expect(stepLabel).toHaveText(/(Bước|Step|Шаг)\s*3\s*\/\s*3/);

  // Step 3 carries the guest-data loss notice (req-prod-009 / ADR-0032) and rules entry.
  await expect(page.getByTestId('onboarding-body')).toContainText(
    /dữ liệu trình duyệt|clear browser data|очистке данных браузера/i
  );
  const linkAccount = page.getByTestId('onboarding-link-account');
  if (await linkAccount.isVisible().catch(() => false)) {
    await linkAccount.click();
    const accountDialog = page.getByRole('dialog', { name: /tài khoản|account|аккаунт/i });
    await expect(accountDialog).toBeVisible();
    await accountDialog.getByRole('button', { name: /đóng|close|закрыть/i }).first().click();
    await expect(accountDialog).toHaveCount(0);
    await expect(onboarding).toBeVisible();
  }

  await page.getByTestId('onboarding-rules').click();
  await expect(page.locator('#rules-title')).toBeVisible();
  await page.keyboard.press('Escape');
  // Rules closes first and returns to onboarding at the same step.
  await expect(page.locator('#rules-title')).toHaveCount(0);
  await expect(onboarding).toBeVisible();
  await expect(stepLabel).toHaveText(/3\s*\/\s*3/);

  await page.getByTestId('onboarding-finish').click();
  await expect(onboarding).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('zodiacludo.onboarding.v1'))).toBe('1');

  // Reload must not re-show onboarding automatically.
  await page.reload();
  await expect(home).toBeVisible({ timeout: 20_000 });
  await expect(onboarding).toHaveCount(0);

  // Reopen from Settings and dismiss with Escape (persisted).
  await page.getByRole('button', { name: /cài đặt|settings|настройки/i }).first().click();
  await page.getByTestId('settings-onboarding').click();
  await expect(onboarding).toBeVisible();
  await expect(stepLabel).toHaveText(/(Bước|Step|Шаг)\s*1\s*\/\s*3/);
  await page.keyboard.press('Escape');
  await expect(onboarding).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('zodiacludo.onboarding.v1'))).toBe('1');
});

test('test-e2e-004 [req-cli-013] roll produces dice or an explicit no-move state', async ({ page }) => {
  await enterHome(page);
  await startBotMatch(page);
  const status = page.getByRole('status').first();
  const before = await status.textContent();
  await page.getByRole('button', { name: ROLL }).first().click();
  // Dice result / no-move prompt / horse prompt are all valid transient states;
  // with 0 legal moves the engine may auto-pass, so assert the game state advanced.
  await expect.poll(async () => status.textContent(), { timeout: 20_000 }).not.toBe(before);
  const after = await status.textContent();
  expect(
    DIE.test(after ?? '') ||
      NO_MOVES.test(after ?? '') ||
      SELECT_HORSE.test(after ?? '') ||
      /Tung được|Vàng:|Lượt \d+/.test(after ?? ''),
    `unexpected game status after roll: ${after}`
  ).toBe(true);
});

test('test-e2e-006 [req-cli-003][ac-07] camera lock and reset controls are reachable', async ({
  page,
}) => {
  await enterHome(page);
  await startBotMatch(page);
  await expect(
    page.getByRole('button', { name: /Khoá góc nhìn|Mở khoá góc nhìn|Lock camera|Unlock camera|Блок\. камеру|Разблок\. камеру/ }).first()
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Đặt lại góc nhìn|Reset camera|Сброс камеры/ }).first()
  ).toBeVisible();
});

test('test-e2e-032 [req-cli-018][ac-32] losing the WebGL context swaps in the playable 2D board of src/components/BoardFallback.tsx', async ({
  page,
}) => {
  // Destination picking lives only in the 3D raycast, so a lost drawing context used to
  // leave the player staring at a cover message inside a match they still controlled.
  await enterHome(page);
  await startBotMatch(page);
  await expect(page.locator('[data-testid="three-board-canvas"] canvas')).toBeVisible({
    timeout: 30_000,
  });

  const lost = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="three-board-canvas"] canvas');
    const gl = el?.getContext('webgl2') ?? el?.getContext('webgl') ?? null;
    const ext = gl?.getExtension('WEBGL_lose_context') ?? null;
    if (!ext) return false;
    ext.loseContext();
    return true;
  });
  expect(lost, 'this browser can force a WebGL context loss').toBe(true);

  const fallback = page.getByTestId('board-fallback');
  await expect(fallback).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('three-board-canvas')).toHaveCount(0);
  await expect(
    fallback.getByText(/mất kết nối vẽ 3D|drawing context was lost|Контекст 3D/i)
  ).toBeVisible();

  const roll = page.getByTestId('board-fallback-roll');
  const move = page.getByTestId('board-fallback-move').first();
  await expect(roll).toBeVisible({ timeout: 30_000 });
  await roll.click();
  // A roll can be legal-move-less and auto-pass, so accept either the pad list or the
  // human's next roll before treating the surface as playable.
  await expect(move.or(roll)).toBeVisible({ timeout: 20_000 });
  if (await move.isVisible()) {
    await move.click();
    // The move was accepted: the bot replies and the 2D surface hands the turn back.
    await expect(roll).toBeVisible({ timeout: 30_000 });
  }

  await page.getByTestId('board-fallback-retry').click();
  await expect(page.getByTestId('three-board-canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('board-fallback')).toHaveCount(0);
});

test('test-e2e-034 [req-cli-002][req-ops-002] direct deep link and Pages 404.html fallback boot the SPA', async ({
  page,
}) => {
  // risk-004 / DIA-171: invitation links (?room=...) and nested paths must not
  // dead-end on GitHub Pages.
  const response = await page.goto('/?room=AB23CD');
  expect(response?.status()).toBe(200);
  await expect(page.getByText(/Zodiac/i).first()).toBeVisible({ timeout: 30_000 });
  expect(new URL(page.url()).searchParams.get('room')).toBe('AB23CD');

  const fallbackRes = await page.request.get('/404.html');
  expect(fallbackRes.status()).toBe(200);
  const fallbackHtml = await fallbackRes.text();
  expect(fallbackHtml).toMatch(/<base href="\/zodiacludo\/"\s*\/?>/);
  expect(fallbackHtml).toContain('spa-fallback.js');
  const scriptRes = await page.request.get('/spa-fallback.js');
  expect(scriptRes.status()).toBe(200);
  expect(await scriptRes.text()).toContain('location.replace');
});

test('test-e2e-005 [req-cli-017] bot match still starts offline after the first load', async ({
  page,
  context,
}) => {
  // DIA-186: the lazy 3D chunks are runtime-cached instead of precached, so the first
  // load must populate that cache before the network goes away.
  await enterHome(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The contract is that every lazy 3D chunk family named by the `zodiac-lazy-3d-js`
  // route reached the cache, not that the cache holds a fixed entry count: a warm-up
  // re-fetch under a second query string, or a fourth lazy chunk appearing, moves the
  // count without changing whether the offline match below can start.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const cache = await caches.open('zodiac-lazy-3d-js');
          const paths = (await cache.keys()).map((request) => new URL(request.url).pathname);
          const warmed = ['ThreeBoardCanvas', 'zodiacModels', 'clayEarthBootScene'];
          return warmed.filter((family) => !paths.some((p) => p.includes(`/assets/${family}-`))).join(',');
        }),
      { timeout: 20_000 }
    )
    .toBe('');

  await context.setOffline(true);
  try {
    await enterHome(page);
    await dismissOnboarding(page);
    await startBotMatch(page);
    await expect(page.getByRole('button', { name: ROLL }).first()).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});
