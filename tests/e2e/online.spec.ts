import { expect, test, type Page } from '@playwright/test';

/**
 * Online E2E against a locally running Worker (docs/50: test-e2e-007, 016, 017).
 * Seat-hold/take_control coverage lives in tests/roomTimers.test.mjs (008/009).
 * Requires `npx wrangler dev --local --port 8787` and `npm run test:e2e:online`.
 */
const WORKER = 'http://127.0.0.1:8787';

async function enterOnline(page: Page): Promise<void> {
  await page.goto('/');
  const boot = page.getByRole('dialog');
  await boot.waitFor({ state: 'visible' });
  await boot.getByRole('button', { name: /Vào chơi|Enter|Войти/ }).click();
  // Home -> online entry via the enabled button.
  await page.getByRole('button', { name: /Chơi với bạn bè|Play with friends|Играть с друзьями/ }).first().click();
  await expect(page.getByRole('button', { name: /Tạo phòng mới|Create Room|Создать комнату/ })).toBeVisible();
}

test.describe('online room (v1.1)', () => {
  test('test-e2e-007 [req-be-006] worker health exposes protocol v2', async ({ request }) => {
    const res = await request.get(`${WORKER}/health`);
    expect(res.ok()).toBeTruthy();
    expect(await res.json()).toMatchObject({ ok: true, protocol: 'zodiac-ludo.v2' });
  });

  test('test-e2e-016 [req-be-001][req-proto-002] create room opens WebSocket and reaches lobby', async ({ page }) => {
    await enterOnline(page);
    await page.getByRole('button', { name: /Tạo phòng mới|Create Room|Создать комнату/ }).click();

    // Lobby title appears once `welcome` arrives and the room snapshot is applied.
    await expect(page.getByText(/Phòng chờ trực tuyến|Online Room Lobby|Комната ожидания/)).toBeVisible({
      timeout: 20_000,
    });
    const status = page.getByTestId('online-connect-status');
    if (await status.count()) await expect(status).not.toContainText(/error|lỗi/i);
  });

  test('test-e2e-017 [req-be-002][req-proto-004] join by room code from a second client', async ({ browser }) => {
    const first = await browser.newPage();
    await enterOnline(first);
    await first.getByRole('button', { name: /Tạo phòng mới|Create Room|Создать комнату/ }).click();
    await expect(
      first.getByText(/Phòng chờ trực tuyến|Online Room Lobby|Комната ожидания/)
    ).toBeVisible({ timeout: 20_000 });

    // The resume record written on `welcome` carries the room code.
    const code = await first.evaluate(() => {
      try {
        const raw = window.localStorage.getItem('zodiacludo.online.resume.v1');
        if (!raw) return null;
        return (JSON.parse(raw) as { roomCode?: string }).roomCode ?? null;
      } catch {
        return null;
      }
    });
    expect(code).toMatch(/^[A-Z0-9]{6}$/);

    const second = await browser.newPage();
    await enterOnline(second);
    await second.getByRole('textbox', { name: /Nhập mã phòng|Enter room code|Введите код/ }).fill(code!);
    await second.getByRole('button', { name: /^Vào phòng$|^Join$|^Войти$/ }).click();
    await expect(
      second.getByText(/Phòng chờ trực tuyến|Online Room Lobby|Комната ожидания/)
    ).toBeVisible({ timeout: 20_000 });

    await first.close();
    await second.close();
  });
});
