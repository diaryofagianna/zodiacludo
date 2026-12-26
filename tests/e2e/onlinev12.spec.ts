import { expect, test, type Page } from '@playwright/test';
import { dismissOnboarding } from './helpers.ts';

/**
 * v1.2 browser gates for the account panel and official leaderboard read model
 * (docs/40, docs/41, ac-04). Runs with `--mode test` (ONLINE_ENABLED=1) and
 * stubs the Worker API so no live OAuth provider is required.
 */
async function dismissBoot(page: Page): Promise<void> {
  // Mirror enterHome() in helpers.ts: boot auto-dismiss depends on software-WebGL
  // timers that can stall under CI load, so retry once with a fresh load instead of
  // failing the whole online suite on a boot-screen race.
  for (let attempt = 0; attempt < 2; attempt++) {
    const boot = page.getByTestId('boot-screen');
    const home = page.locator('[data-start="true"]').first();
    // The boot screen auto-dismisses on a timer, so it can be gone (or unmounting)
    // before we press anything; wait for boot or home, then dismiss only if still there.
    await expect(boot.or(home)).toBeVisible({ timeout: 20_000 });
    if (await boot.isVisible().catch(() => false)) {
      // DOM click invokes BootScreen's dismiss() directly; pointer/keyboard
      // actionability checks can time out while SwiftShader occupies the main thread.
      await boot
        .getByRole('button', { name: /Vào chơi|Enter|Войти/ })
        .evaluate((el: HTMLElement) => el.click())
        .catch(() => {});
    }
    try {
      await expect(home).toBeVisible({ timeout: 30_000 });
      break;
    } catch (error) {
      if (attempt === 1) throw error;
      await page.reload();
    }
  }
  await dismissOnboarding(page);
}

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
  await dismissBoot(page);
}

test('test-e2e-023 [req-prod-004][req-prod-009][r-adr-0008] account panel and official leaderboard render from the v1.2 endpoints', async ({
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


test('test-e2e-024 [req-sec-008] cross-origin auth popup message from the Worker origin signs the account in', async ({
  page,
  context,
}) => {
  // Regression: the Worker serves `/api/auth/complete` from its own origin and posts
  // `zodiacludo:auth` back to the Pages origin. The client must accept messages from
  // the configured API origin (not just window.location.origin) or the modal stays guest.
  await page.route(/\/api\/auth\/config/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ providers: ['google'], signingReady: true }),
    });
  });
  await page.route(/\/api\/auth\/token/, async (route) => {
    const body = route.request().postDataJSON() as { grant_type?: string } | null;
    if (body?.grant_type === 'authorization_code') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': 'http://127.0.0.1:3000', 'access-control-allow-credentials': 'true' },
        body: JSON.stringify({
          accessToken: 'test-access-token',
          account: { id: 'acc_test', displayName: 'Test Player', mascot: 'ty', createdAt: 1 },
        }),
      });
      return;
    }
    await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_refresh_token' }) });
  });
  await page.route(/\/api\/leaderboard/, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: [] }) });
  });
  // The popup navigates to the Worker origin; serve a stub that posts the auth message
  // from THAT origin to the opener, mirroring the real `/api/auth/complete` page.
  await context.route(/http:\/\/127\.0\.0\.1:8787\/api\/auth\/start/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<script>window.opener.postMessage({type:'zodiacludo:auth',code:'code_exchange_1234567890abcdef'},'http://127.0.0.1:3000');</script>`,
    });
  });

  await page.goto('/');
  await dismissBoot(page);
  await page.getByRole('button', { name: /cài đặt|settings|настройки/i }).first().click();
  await page.getByRole('menuitem', { name: /tài khoản|account|аккаунт/i }).click();
  await expect(page.getByRole('dialog', { name: /tài khoản|account|аккаунт/i })).toBeVisible();

  const [popup] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('dialog').getByRole('button', { name: /đăng nhập với google|sign in with google|войти через google/i }).click(),
  ]);
  void popup;

  await expect(page.getByText('Test Player')).toBeVisible();
  await expect(page.getByRole('button', { name: /đăng xuất|sign out|выход/i })).toBeVisible();
});

test('test-e2e-025 [req-sec-008] failed token exchange shows an error in the account panel', async ({ page, context }) => {
  await page.route(/\/api\/auth\/config/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ providers: ['google'], signingReady: true }),
    });
  });
  await page.route(/\/api\/auth\/token/, async (route) => {
    await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_code' }) });
  });
  await page.route(/\/api\/leaderboard/, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: [] }) });
  });
  await context.route(/http:\/\/127\.0\.0\.1:8787\/api\/auth\/start/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<script>window.opener.postMessage({type:'zodiacludo:auth',code:'code_exchange_1234567890abcdef'},'http://127.0.0.1:3000');</script>`,
    });
  });

  await page.goto('/');
  await dismissBoot(page);
  await page.getByRole('button', { name: /cài đặt|settings|настройки/i }).first().click();
  await page.getByRole('menuitem', { name: /tài khoản|account|аккаунт/i }).click();
  await expect(page.getByRole('dialog', { name: /tài khoản|account|аккаунт/i })).toBeVisible();

  const [popup] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('dialog').getByRole('button', { name: /đăng nhập với google|sign in with google|войти через google/i }).click(),
  ]);
  void popup;

  await expect(page.getByRole('alert')).toContainText(
    /không thể hoàn tất đăng nhập|could not finish signing in|не удалось завершить вход/i,
  );
});

test('test-e2e-026 [req-sec-008] blocked sign-in popup shows an error in the account panel', async ({ page }) => {
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.route(/\/api\/auth\/config/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ providers: ['google'], signingReady: true }),
    });
  });
  await page.route(/\/api\/auth\/token/, async (route) => {
    await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_refresh_token' }) });
  });
  await page.route(/\/api\/leaderboard/, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: [] }) });
  });

  await page.goto('/');
  await dismissBoot(page);
  await page.getByRole('button', { name: /cài đặt|settings|настройки/i }).first().click();
  await page.getByRole('menuitem', { name: /tài khoản|account|аккаунт/i }).click();
  await expect(page.getByRole('dialog', { name: /tài khoản|account|аккаунт/i })).toBeVisible();

  await page.getByRole('dialog').getByRole('button', { name: /đăng nhập với google|sign in with google|войти через google/i }).click();
  await expect(page.getByRole('alert')).toContainText(
    /chặn cửa sổ đăng nhập|blocked the sign-in window|заблокировал окно входа/i,
  );
});

test('test-e2e-036 [req-prod-004][req-prod-009] leaderboard tab separates error, disabled and empty; retry recovers', async ({
  page,
}) => {
  // DIA-151: a failed fetch must not look like an empty leaderboard, and a
  // disabled read model (403) must explain itself instead of offering retries.
  let leaderboard: { status: number; body: unknown } = { status: 500, body: { error: 'internal' } };
  await page.route(/\/api\/auth\/config/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ providers: ['google'], signingReady: true }),
    });
  });
  await page.route(/\/api\/auth\/token/, async (route) => {
    await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_refresh_token' }) });
  });
  await page.route(/\/api\/leaderboard/, async (route) => {
    await route.fulfill({
      status: leaderboard.status,
      contentType: 'application/json',
      body: JSON.stringify(leaderboard.body),
    });
  });

  const openLeaderboardTab = async () => {
    await page.getByRole('button', { name: /cài đặt|settings|настройки/i }).first().click();
    await page.getByRole('menuitem', { name: /thành tích|records|рекорды/i }).click();
    await page.getByRole('button', { name: /^xếp hạng$|^leaderboard$|^рейтинг$/i }).click();
  };
  const closeRecords = async () => {
    await page.getByRole('button', { name: /đóng thành tích|close records|закрыть рекорды/i }).click();
  };

  await page.goto('/');
  await dismissBoot(page);

  // 1) Server error: explicit message + retry, never the empty-state copy.
  await openLeaderboardTab();
  await expect(page.getByTestId('leaderboard-status')).toContainText(
    /không tải được|could not load|не удалось загрузить/i,
  );
  await expect(page.getByTestId('leaderboard-retry')).toBeVisible();
  await expect(
    page.getByText(/chưa có người chơi đủ điều kiện|no eligible players|пока нет игроков/i),
  ).toHaveCount(0);

  // 2) Retry after the server recovers renders the official entries.
  leaderboard = {
    status: 200,
    body: {
      entries: [
        { account_id: 'acc_veteran', points: 30, games: 12, wins: 6, updated_at: 1, display_name: 'Veteran', mascot: 'ty' },
      ],
    },
  };
  await page.getByTestId('leaderboard-retry').click();
  await expect(page.getByText('Veteran')).toBeVisible();

  // 3) 403 = read model disabled: a distinct notice, no retry button.
  leaderboard = { status: 403, body: { error: 'leaderboard_disabled' } };
  await closeRecords();
  await openLeaderboardTab();
  await expect(page.getByTestId('leaderboard-status')).toContainText(/đang tắt|disabled|отключена/i);
  await expect(page.getByTestId('leaderboard-retry')).toHaveCount(0);

  // 4) A successful but empty leaderboard is the empty state, not an error.
  leaderboard = { status: 200, body: { entries: [] } };
  await closeRecords();
  await openLeaderboardTab();
  await expect(
    page.getByText(/chưa có người chơi đủ điều kiện|no eligible players|пока нет игроков/i),
  ).toBeVisible();
  await expect(page.getByTestId('leaderboard-retry')).toHaveCount(0);
});
