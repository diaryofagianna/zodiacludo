import { expect, test, type Page } from '@playwright/test';

/**
 * v1.2 browser gates for the account panel and official leaderboard read model
 * (docs/40, docs/41, ac-04). Runs with `--mode test` (ONLINE_ENABLED=1) and
 * stubs the Worker API so no live OAuth provider is required.
 */
async function enterOnlineV12(page: Page): Promise<void> {
  await page.route(/\/api\/auth\/config/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ providers: ['google', 'apple'], signingReady: true }),
    });
  });
  await page.route(/\/api\/auth\/token/, async (route) => {
    await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_refresh_token' }) });
  });
  await page.route(/\/api\/leaderboard/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        entries: [
          { account_id: 'acc_veteran', points: 30, games: 12, wins: 6, updated_at: 1, display_name: 'Veteran', mascot: 'ty' },
        ],
      }),
    });
  });

  await page.goto('/');
  const boot = page.getByRole('dialog');
  await boot.waitFor({ state: 'visible' });
  await boot.getByRole('button', { name: /Vào chơi|Enter|Войти/ }).click();
}

test('test-e2e-023 [req-prod-004][r-adr-0008] account panel and official leaderboard render from the v1.2 endpoints', async ({
  page,
}) => {
  await enterOnlineV12(page);

  await page.getByRole('button', { name: /cài đặt|settings|настройки/i }).first().click();
  await page.getByRole('menuitem', { name: /tài khoản|account|аккаунт/i }).click();
  await expect(page.getByRole('dialog', { name: /tài khoản|account|аккаунт/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /đăng nhập với google|sign in with google|войти через google/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /đăng nhập với apple|sign in with apple|войти через apple/i })).toBeVisible();
  await page.getByRole('button', { name: /đóng xem lại|close replay|закрыть повтор/i }).click();

  // Records -> leaderboard tab fetches the official D1 read model.
  await page.getByRole('button', { name: /cài đặt|settings|настройки/i }).first().click();
  await page.getByRole('menuitem', { name: /thành tích|records|рекорды/i }).click();
  await page.getByRole('button', { name: /^xếp hạng$|^leaderboard$|^рейтинг$/i }).click();
  await expect(page.getByText('Veteran')).toBeVisible();
  await expect(page.getByText('30', { exact: false })).toBeVisible();
});
