import { expect, test, type Page } from '@playwright/test';
import { enterHome } from './helpers.ts';

/**
 * Online E2E against a locally running Worker (docs/50: test-e2e-007, 016, 017, 021, 027, 031).
 * Seat-hold/take_control coverage lives in tests/roomTimers.test.mjs (008/009).
 * Requires `npx wrangler dev --local --port 8787 --var ALLOW_LOCALHOST_ORIGINS:true`
 * (the page runs on http://127.0.0.1:3000 and loopback origins are dev-only, req-sec-002)
 * and `npm run test:e2e:online`.
 */
const WORKER = 'http://127.0.0.1:8787';

interface ServerFrame {
  type?: string;
  seq?: number;
  seat?: number;
  code?: string;
  message?: string;
  at: number;
}

interface BotTurn {
  seat: number;
  start: ServerFrame;
  rolled: ServerFrame | null;
  moved: ServerFrame | null;
  ended: ServerFrame | null;
  next: ServerFrame | null;
}

/**
 * Collect every native-bot turn (seat !== 0) in arrival order, with the frames that
 * belong to it. A complete turn has `rolled` -> `moved` (when a legal move exists) ->
 * `turnended` -> next `turnstarted`. Regression guard for the 6.1 auto-play bug, where
 * a native-bot seat only sat out the 30s turn timer and never rolled or moved.
 */
function collectBotTurns(frames: ServerFrame[]): BotTurn[] {
  const turns: BotTurn[] = [];
  for (let i = 0; i < frames.length; i++) {
    const start = frames[i];
    if (start.type !== 'turnstarted' || start.seat === undefined || start.seat === 0) continue;
    const turn: BotTurn = { seat: start.seat, start, rolled: null, moved: null, ended: null, next: null };
    let endedIndex = -1;
    for (let j = i + 1; j < frames.length; j++) {
      const f = frames[j];
      if (f.type === 'rolled' && f.seat === turn.seat && !turn.rolled) turn.rolled = f;
      if (f.type === 'moved' && f.seat === turn.seat && !turn.moved) turn.moved = f;
      if (f.type === 'turnended' && f.seat === turn.seat) {
        turn.ended = f;
        endedIndex = j;
        break;
      }
    }
    if (endedIndex !== -1) {
      turn.next = frames.slice(endedIndex + 1).find((f) => f.type === 'turnstarted') ?? null;
    }
    turns.push(turn);
  }
  return turns;
}

function findFullBotTurn(frames: ServerFrame[]): BotTurn | null {
  return (
    collectBotTurns(frames).find(
      (t) => t.rolled !== null && t.moved !== null && t.ended !== null && t.next !== null
    ) ?? null
  );
}

async function enterOnline(page: Page): Promise<void> {
  // Boot auto-dismisses on a timer; enterHome tolerates the dialog unmounting mid-click.
  await enterHome(page);
  // Home -> online entry via the enabled button.
  await page.getByRole('button', { name: /Chơi với bạn bè|Play with friends|Играть с друзьями/ }).first().click();
  await expect(page.getByRole('button', { name: /Tạo phòng mới|Create Room|Создать комнату/ })).toBeVisible();
}

test.describe('[req-be-001][req-proto-002] online room (v1.1)', () => {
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

    // DIA-184: the guest's ready button is a real two-way toggle backed by the
    // server `ready` flag, not a cosmetic aria-pressed switch.
    const readyBtn = second.getByRole('button', { name: /^Sẵn sàng$|^Ready$|^Готов$/ });
    const cancelBtn = second.getByRole('button', { name: /^Hủy sẵn sàng$|^Not Ready$|^Не готов$/ });
    await readyBtn.click();
    await expect(cancelBtn).toBeVisible({ timeout: 15_000 });
    await cancelBtn.click();
    await expect(readyBtn).toBeVisible({ timeout: 15_000 });

    await first.close();
    await second.close();
  });

  test('test-e2e-021 [ac-23][req-seat-004][req-be-007] native-bot plays a full turn over the online stack', async ({
    browser,
  }) => {
    // Bots start with all four pieces in the yard, so a single roll may have no legal
    // move (the engine then ends the turn with `no_moves`). Each attempt starts a fresh
    // room with seat 1 as the first seat; retry with a new guest id until a bot turn
    // contains an actual `moved` frame. Every attempt still asserts the bot acts
    // promptly, so the regression is checked on each try.
    const MAX_ATTEMPTS = 5;
    let observed: { turn: BotTurn; attempts: number } | null = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS && observed === null; attempt++) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const frames: ServerFrame[] = [];
      page.on('websocket', (ws) => {
        ws.on('framereceived', (frame) => {
          try {
            const raw = typeof frame.payload === 'string' ? frame.payload : frame.payload.toString('utf8');
            const msg = JSON.parse(raw) as Record<string, unknown>;
            if (msg && typeof msg === 'object' && typeof msg.type === 'string') {
              frames.push({ ...(msg as object), at: Date.now() } as ServerFrame);
            }
          } catch {
            // Ignore binary/non-JSON frames (none expected in v2).
          }
        });
      });

      await enterOnline(page);
      await page.getByRole('button', { name: /Tạo phòng mới|Create Room|Создать комнату/ }).click();
      await expect(
        page.getByText(/Phòng chờ trực tuyến|Online Room Lobby|Комната ожидания/)
      ).toBeVisible({ timeout: 20_000 });

      // Host alone -> seats 1..3 are native bots (docs/31 seat fill); force seat 1 to
      // move first so the bot turn happens before the human seat blocks the match.
      await page.getByRole('button', { name: /^(Lá|Green|Зел)$/ }).click();
      await expect
        .poll(() => frames.some((f) => f.type === 'settingsupdated'), { timeout: 5_000 })
        .toBe(true);

      await page.locator('[data-start="true"]').click();
      await expect
        .poll(() => frames.some((f) => f.type === 'matchstarted'), { timeout: 10_000 })
        .toBe(true);
      const started = frames.find((f) => f.type === 'matchstarted') as ServerFrame & { firstSeat?: number };
      expect(started.firstSeat, 'starting seat was set to the seat 1 bot').toBe(1);

      // Wait until a bot turn with a move is complete, the human turn starts, or 8s.
      const deadline = Date.now() + 8_000;
      while (
        Date.now() < deadline &&
        findFullBotTurn(frames) === null &&
        !frames.some((f) => f.type === 'turnstarted' && f.seat === 0)
      ) {
        await page.waitForTimeout(100);
      }

      const errors = frames.filter((f) => f.type === 'error');
      expect(errors.map((e) => `${e.code}: ${e.message}`)).toEqual([]);

      const botTurns = collectBotTurns(frames);
      // The loop may stop the moment the first moving turn lands, leaving the next
      // bot turn mid-flight; only completed turns are checked for promptness.
      const completed = botTurns.filter((t) => t.ended !== null);
      expect(completed.length, 'at least one native-bot turn completed').toBeGreaterThan(0);
      for (const turn of completed) {
        expect(turn.rolled, `seat ${turn.seat} bot rolled on its own turn`).not.toBeNull();
        // The alarm chain drives the bot: roll within ~1s of turnstarted, end within ~1s.
        expect(turn.rolled!.at - turn.start.at).toBeLessThan(3_000);
        expect(turn.ended!.at - turn.start.at).toBeLessThan(4_000);
      }

      const full = findFullBotTurn(frames);
      if (full) {
        expect(full.moved!.seq).toBeGreaterThan(full.rolled!.seq!);
        expect(full.next!.seat).not.toBe(full.seat);
        expect(full.next!.at - full.start.at).toBeLessThan(4_000);
        observed = { turn: full, attempts: attempt };
      }
      await context.close();
    }

    expect(
      observed,
      `a native-bot completed roll -> move -> turn end within ${MAX_ATTEMPTS} fresh rooms`
    ).not.toBeNull();
  });
});

/** Two humans start a room, then the guest leaves via pause → `remaining_human_wins` (docs/31). */
async function finishOnlineByGuestLeave(host: Page, guest: Page): Promise<void> {
  await enterOnline(host);
  await host.getByRole('button', { name: /Tạo phòng mới|Create Room|Создать комнату/ }).click();
  await expect(
    host.getByText(/Phòng chờ trực tuyến|Online Room Lobby|Комната ожидания/)
  ).toBeVisible({ timeout: 20_000 });
  const code = await host.evaluate(() => {
    const raw = window.localStorage.getItem('zodiacludo.online.resume.v1');
    return raw ? ((JSON.parse(raw) as { roomCode?: string }).roomCode ?? null) : null;
  });
  expect(code).toMatch(/^[A-Z0-9]{6}$/);

  await enterOnline(guest);
  await guest.getByRole('textbox', { name: /Nhập mã phòng|Enter room code|Введите код/ }).fill(code!);
  await guest.getByRole('button', { name: /^Vào phòng$|^Join$|^Войти$/ }).click();
  await expect(
    guest.getByText(/Phòng chờ trực tuyến|Online Room Lobby|Комната ожидания/)
  ).toBeVisible({ timeout: 20_000 });

  // Only the host's seat is auto-ready at `startmatch` (docs/31), so the guest opts in first.
  await guest.getByRole('button', { name: /^Sẵn sàng$|^Ready$|^Готов$/ }).click();
  await host.locator('[data-start="true"]').click();
  await expect(host.locator('#victory-title')).toHaveCount(0);
  await guest.getByRole('button', { name: /Tạm dừng|Pause|Пауза/ }).first().click();
  await guest.getByRole('button', { name: /Về trang chủ|Back to home|На главную/ }).click();
  await guest.getByRole('button', { name: /^Rời phòng$|^Leave room$|^Покинуть$/ }).click();
  // The guest is back on the home screen, so its seat's `leave` command really was sent.
  await expect(guest.locator('[data-start="true"]').first()).toBeVisible({ timeout: 20_000 });
}

test.describe('[req-proto-016] matchended results screen', () => {
  test('test-e2e-031 [req-proto-016][req-seat-011][ac-31] results in src/components/GameModals.tsx: a forfeited opponent ends the room and the survivor gets the server standings', async ({
    browser,
  }) => {
    // Two humans start the match, then the second one leaves through the pause menu. The
    // room ends as `remaining_human_wins` (docs/31), so the host must show the standings the
    // server announced in `matchended` — rank 1/2, the forfeited tag, the bots unranked —
    // and must not offer a rematch, because a finished room has no transition back to play.
    test.setTimeout(120_000);
    const host = await browser.newPage();
    const guest = await browser.newPage();
    const guestErrors: string[] = [];
    guest.on('pageerror', (e) => guestErrors.push(e.message));

    await finishOnlineByGuestLeave(host, guest);

    await expect(host.locator('#victory-title')).toBeVisible({ timeout: 20_000 });
    await expect(
      host.getByText(/kết thúc ván|finished its match|завершила партию/i)
    ).toBeVisible();
    await expect(host.locator('[data-seat="0"][data-rank="1"]')).toBeVisible();
    await expect(host.locator('[data-seat="1"][data-rank="2"]')).toContainText(
      /Bỏ cuộc|Forfeited|Выбыл/
    );
    await expect(host.locator('[data-seat="2"][data-rank="excluded"]')).toBeVisible();
    await expect(host.locator('[data-seat="3"][data-rank="excluded"]')).toBeVisible();
    // No play-again affordance: the room is `finished` and cannot be restarted (docs/31).
    await expect(host.locator('[data-start="true"]')).toHaveCount(0);
    // DIA-157: a participant can open the archived online replay from the results screen,
    // and the fallback notice is not shown when the archive loads (ADR-0042).
    const replayButton = host.locator('button[title="Xem lại ván online"]');
    await expect(replayButton).toBeVisible({ timeout: 20_000 });
    await expect(host.getByTestId('online-replay-unavailable')).toHaveCount(0);
    await replayButton.click();
    await expect(host.locator('#replay-modal-title')).toBeVisible({ timeout: 10_000 });
    await expect(host.getByText(/Bắt đầu ván/)).toBeVisible();
    await host.getByRole('button', { name: /Đóng xem lại/ }).click();
    await expect(host.locator('#replay-modal-title')).toHaveCount(0);
    expect(guestErrors).toEqual([]);

    await host.close();
    await guest.close();
  });

});

test.describe('[r-adr-0046] online dice animation', () => {  test('test-e2e-027 [r-adr-0046] online roll animates the 3D dice on the board', async ({
    page,
  }) => {
    // Regression: online matches never run the local engine, so `rollSignal` stayed 0
    // and the 3D dice never tumbled. Host alone (seats 1-3 are bots), make the host
    // seat 0 the first seat so the human can roll right away.
    //
    // The native bots act within ~1 s each after the host seat, so other seats keep
    // rolling after the host does: `data-dice-rolling` stays `'true'` across those
    // rolls and the scene stops on a frame where the dice animation has wound down
    // (ADR-0046: the flush is frame-timed, not a fixed timeout). The assertion is
    // therefore "the attribute flipped on for the roll and then goes away on its own",
    // not a fixed 5 s wait for `null` tied to the host roll alone.
    //
    // Sound: online play never calls `useGameSession`, so the dice rattle was missing.
    // It is now played by `useOnlineRoom` on every `rolled` event; count the Web Audio
    // oscillators the rattle creates (4 clicks) to prove the cue fires online.
    await page.addInitScript(() => {
      const w = window as unknown as { AudioContext?: typeof AudioContext; __audioOscillators?: number };
      const Ctor = w.AudioContext;
      if (!Ctor) return;
      w.__audioOscillators = 0;
      const createOscillator = Ctor.prototype.createOscillator;
      Ctor.prototype.createOscillator = function (this: AudioContext) {
        w.__audioOscillators = (w.__audioOscillators ?? 0) + 1;
        return createOscillator.call(this);
      };
    });
    await enterOnline(page);
    await page.getByRole('button', { name: /Tạo phòng mới|Create Room|Создать комнату/ }).click();
    await expect(
      page.getByText(/Phòng chờ trực tuyến|Online Room Lobby|Комната ожидания/)
    ).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: /^(Đỏ|Red|Красн)$/ }).click();
    await page.locator('[data-start="true"]').click();
    const canvas = page.locator('[data-testid="three-board-canvas"]');
    await expect(canvas).toBeVisible({ timeout: 20_000 });

    // Record the observable's history *before* the roll is requested so a short
    // tumble (0.34 s) can never be missed between two polls.
    await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-testid="three-board-canvas"]');
      const history: Array<string | null> = [];
      (window as unknown as { __diceRollingHistory: Array<string | null> }).__diceRollingHistory =
        history;
      if (!el) return;
      history.push(el.getAttribute('data-dice-rolling'));
      const observer = new MutationObserver(() => {
        history.push(el.getAttribute('data-dice-rolling'));
      });
      observer.observe(el, { attributes: true, attributeFilter: ['data-dice-rolling'] });
      (window as unknown as { __diceRollingObserver: MutationObserver }).__diceRollingObserver =
        observer;
    });

    const oscillators = () =>
      page.evaluate(
        () => (window as unknown as { __audioOscillators?: number }).__audioOscillators ?? 0
      );
    const rollBtn = page.getByRole('button', { name: /Tung xúc xắc|Roll dice|Бросить кости/ }).first();
    await expect(rollBtn).toBeVisible({ timeout: 20_000 });
    await rollBtn.click();

    await expect
      .poll(async () => page.evaluate(() => (window as unknown as { __diceRollingHistory: Array<string | null> }).__diceRollingHistory.includes('true')), { timeout: 5_000 })
      .toBe(true);

    // The rattle (4 clicks) fired for the confirmed roll; a double cue would be 8
    // oscillators. The count may already include bots' rolls or the victory chord by
    // the time it is read, so the rattle is identified by the first burst reaching 4
    // before the game ends.
    await expect.poll(oscillators, { timeout: 2_000 }).toBeGreaterThanOrEqual(4);

    // The animation winds down on its own and the scene clears the observable to `null`
    // again (it may flip back on for the following bot seat's roll, so wait for the
    // history's latest value rather than checking a single read).
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              (window as unknown as { __diceRollingHistory: Array<string | null> }).__diceRollingHistory.at(-1) ??
              null
          ),
        { timeout: 20_000 }
      )
      .toBeNull();
  });
});
