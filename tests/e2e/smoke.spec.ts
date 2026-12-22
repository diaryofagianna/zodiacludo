import { expect, test, type Page } from '@playwright/test';
import { enterHome, startBotMatch } from './helpers.ts';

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

test('test-e2e-001 [req-prod-001][ac-01] bot match starts without an account', async ({ page }) => {
  await enterHome(page);
  await startBotMatch(page);
  await expect(page.getByRole('button', { name: ROLL }).first()).toBeVisible();
  await expect(page.getByText(/0\/4|0 of 4|0 из 4/).first()).toBeVisible();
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
