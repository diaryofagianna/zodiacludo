/**
 * Phủ logic client thuần Node cho cổng coverage toàn repo UI (DIA-165).
 * Các module ở đây chạy được không cần DOM/WebGL; lớp React/3D đã có cổng
 * browser E2E riêng (docs/50). Test id: test-unit-066…081, 090.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import {
  CHARACTER_IDS,
  DEFAULT_SEAT_CHARACTERS,
  ZODIAC_IDS,
  isCharacterId,
  readStoredCharacters,
  writeStoredCharacters,
} from '../src/game/characters.ts';
import {
  EMPTY_PROFILE,
  MAX_COMMAND_LOG_RECORDS,
  MAX_HISTORY,
  MAX_REPLAY_RECORDS,
  PROFILE_STORAGE_KEY,
  encodeBoardSnapshot,
  hasReplayData,
  loadPlayerProfile,
  recordMatch,
  rebuildReplayFromCommandLog,
  savePlayerProfile,
  winRate,
} from '../src/game/playerProfile.ts';
import { RULES_VERSION, apply, createGame, legalMoves } from '../src/game/rules.ts';
import { I18N, createLocalizedPlayers, formatGameLog, isDefaultPlayerName, normalizeLang } from '../src/i18n/index.ts';
import { serverStandingsToRows } from '../src/game/onlineStandings.ts';
import { buildOnlineMoveMessage } from '../src/game/onlineCommands.ts';
import { authClient } from '../src/game/authClient.ts';
import { ONLINE_API_BASE, ONLINE_CONFIG_READY, ONLINE_ENABLED, ONLINE_WS_BASE } from '../src/game/onlineConfig.ts';
import { ZODIAC_IDS as SHARED_ZODIAC_IDS } from '../src/shared.ts';
import { buildOnlineReplay, fetchOnlineReplay } from '../src/game/onlineReplay.ts';
import { ZodiacNetClient } from '../src/game/netClient.ts';
import { PROTOCOL_SUBPROTOCOL } from '../src/game/protocol.ts';

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

/** localStorage giả lập trong Node; trả về kho để kiểm tra nội dung đã ghi. */
function mockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => store.delete(k),
  };
  globalThis.window = { localStorage: storage };
  return store;
}
function unmockWindow() {
  delete globalThis.window;
}
function jsonResponse(body, ok = true, status = 200) {
  return { ok, status, json: async () => body };
}
function stubFetch(handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

const ACCOUNT = { id: 'a1', displayName: 'An', mascot: 'ty', createdAt: 1 };

function baseConfig(overrides = {}) {
  return {
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'bot', botLevel: 'casual' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
    ...overrides,
  };
}

await check('test-unit-066 [req-prod-008] characters: isCharacterId + đọc/ghi localStorage an toàn với dữ liệu hỏng', () => {
  assert.equal(isCharacterId('ty'), true);
  assert.equal(isCharacterId('classic'), false);
  assert.equal(isCharacterId(null), false);
  assert.equal(CHARACTER_IDS.length, 12);
  // Không có window → mặc định theo ghế.
  unmockWindow();
  assert.deepEqual(readStoredCharacters(), DEFAULT_SEAT_CHARACTERS);
  // JSON hỏng / không phải object / giá trị lạ → giữ mặc định.
  mockStorage({ zodiacludo_characters: '{broken' });
  assert.deepEqual(readStoredCharacters(), DEFAULT_SEAT_CHARACTERS);
  mockStorage({ zodiacludo_characters: '42' });
  assert.deepEqual(readStoredCharacters(), DEFAULT_SEAT_CHARACTERS);
  mockStorage({ zodiacludo_characters: JSON.stringify({ 0: 'ty', 1: 'khong-ton-tai', 2: 'mao' }) });
  const read = readStoredCharacters();
  assert.equal(read[0], 'ty');
  assert.equal(read[1], DEFAULT_SEAT_CHARACTERS[1]);
  assert.equal(read[2], 'mao');
  // Ghi rồi đọc lại khớp; lỗi storage bị nuốt, không ném.
  const store = mockStorage();
  writeStoredCharacters({ 0: 'ty', 1: 'suu', 2: 'dan', 3: 'mao' });
  assert.deepEqual(JSON.parse(store.get('zodiacludo_characters')), { 0: 'ty', 1: 'suu', 2: 'dan', 3: 'mao' });
  globalThis.window = {
    localStorage: {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    },
  };
  assert.deepEqual(readStoredCharacters(), DEFAULT_SEAT_CHARACTERS);
  writeStoredCharacters(DEFAULT_SEAT_CHARACTERS); // không ném
  unmockWindow();
});

await check('test-unit-067 [req-prod-004][ac-04] playerProfile: loadPlayerProfile khử dữ liệu hỏng, kẹp wins ≤ gamesPlayed, cắt tên 24 ký tự', () => {
  unmockWindow();
  assert.deepEqual(loadPlayerProfile(), EMPTY_PROFILE);
  mockStorage({ [PROFILE_STORAGE_KEY]: 'not-json' });
  assert.deepEqual(loadPlayerProfile(), EMPTY_PROFILE);
  mockStorage({ [PROFILE_STORAGE_KEY]: 'null' });
  assert.deepEqual(loadPlayerProfile(), EMPTY_PROFILE);
  const goodRecord = {
    id: 'm1',
    finishedAt: 1000,
    mode: 'bot',
    players: 4,
    diceMode: 'one',
    winnerSeat: 0,
    winnerCharacter: 'ty',
    humanWon: true,
    turns: 12,
    kicks: 3,
    reason: 'finished',
  };
  const history = [goodRecord, { id: 5 }, null, { ...goodRecord, id: 'm2', winnerSeat: 9, winnerCharacter: 'fake', turns: -3, kicks: 'x' }];
  mockStorage({
    [PROFILE_STORAGE_KEY]: JSON.stringify({
      displayName: 'X'.repeat(40),
      botDifficulty: 'smart',
      gamesPlayed: 2,
      wins: 9,
      kicks: 4,
      history,
    }),
  });
  const p = loadPlayerProfile();
  assert.equal(p.displayName.length, 24);
  assert.equal(p.botDifficulty, 'smart');
  assert.equal(p.wins, 2, 'wins không vượt gamesPlayed');
  assert.equal(p.history.length, 2, 'bản ghi hỏng bị loại');
  assert.equal(p.history[1].winnerSeat, null);
  assert.equal(p.history[1].winnerCharacter, null);
  assert.equal(p.history[1].turns, 0);
  assert.equal(p.history[1].kicks, 0);
  // Lịch sử bị cắt còn MAX_HISTORY.
  const many = Array.from({ length: MAX_HISTORY + 5 }, (_, i) => ({ ...goodRecord, id: `m${i}` }));
  mockStorage({ [PROFILE_STORAGE_KEY]: JSON.stringify({ history: many }) });
  assert.equal(loadPlayerProfile().history.length, MAX_HISTORY);
  unmockWindow();
});

await check('test-unit-068 [req-prod-004] recordMatch/winRate: ván local không cộng thống kê, commandLog thắng replay, prune theo hạn mức', () => {
  const rec = (over = {}) => ({
    id: 'm',
    finishedAt: 1,
    mode: 'bot',
    players: 4,
    diceMode: 'one',
    winnerSeat: 0,
    winnerCharacter: null,
    humanWon: true,
    turns: 5,
    kicks: 2,
    reason: 'finished',
    ...over,
  });
  let p = { ...EMPTY_PROFILE };
  p = recordMatch(p, rec());
  assert.equal(p.gamesPlayed, 1);
  assert.equal(p.wins, 1);
  assert.equal(p.kicks, 2);
  p = recordMatch(p, rec({ mode: 'local', id: 'm2' }));
  assert.equal(p.gamesPlayed, 1, 'ván chuyền tay không tính thống kê cá nhân');
  assert.equal(p.history.length, 2);
  assert.equal(p.history[0].humanWon, false);
  assert.equal(winRate(p), 100);
  assert.equal(winRate(EMPTY_PROFILE), 0);
  // commandLog được giữ và replay snapshot bị bỏ khi có log.
  const log = { config: baseConfig(), commands: [{ type: 'roll' }] };
  const withBoth = recordMatch(EMPTY_PROFILE, rec({ commandLog: log, replay: [{ seat: 0, kind: 'start', board: [] }] }));
  assert.ok(withBoth.history[0].commandLog);
  assert.equal(withBoth.history[0].replay, undefined);
  assert.equal(hasReplayData(withBoth.history[0]), true);
  assert.equal(hasReplayData(null), false);
  assert.equal(hasReplayData(rec()), false);
  assert.equal(hasReplayData(rec({ replay: [{ seat: 0, kind: 'start', board: [] }] })), true);
  // Prune: replay mất sau MAX_REPLAY_RECORDS, commandLog mất sau MAX_COMMAND_LOG_RECORDS.
  let acc = { ...EMPTY_PROFILE };
  for (let i = 0; i < MAX_HISTORY; i++) {
    acc = recordMatch(acc, rec({ id: `m${i}`, commandLog: log, replay: [{ seat: 0, kind: 'start', board: [] }] }));
  }
  assert.equal(acc.history.length, MAX_HISTORY);
  assert.ok(acc.history[MAX_COMMAND_LOG_RECORDS - 1].commandLog);
  assert.equal(acc.history[MAX_COMMAND_LOG_RECORDS].commandLog, undefined);
  assert.ok(acc.history[MAX_REPLAY_RECORDS - 1].replay === undefined, 'có log thì không có snapshot');
  // Không có log: snapshot chỉ giữ MAX_REPLAY_RECORDS ván đầu.
  let acc2 = { ...EMPTY_PROFILE };
  for (let i = 0; i < MAX_HISTORY; i++) {
    acc2 = recordMatch(acc2, rec({ id: `s${i}`, replay: [{ seat: 0, kind: 'start', board: [] }] }));
  }
  assert.ok(acc2.history[MAX_REPLAY_RECORDS - 1].replay);
  assert.equal(acc2.history[MAX_REPLAY_RECORDS].replay, undefined);
});

await check('test-unit-069 [req-prod-004] savePlayerProfile: round-trip, hết dung lượng thì bỏ replay giữ chỉ số, storage bị chặn không ném', () => {
  const store = mockStorage();
  const profile = {
    ...EMPTY_PROFILE,
    displayName: 'An',
    gamesPlayed: 3,
    wins: 1,
    history: [
      {
        id: 'm1',
        finishedAt: 1,
        mode: 'bot',
        players: 4,
        diceMode: 'one',
        winnerSeat: 0,
        winnerCharacter: null,
        humanWon: true,
        turns: 1,
        kicks: 0,
        reason: 'finished',
        replay: [{ seat: 0, kind: 'start', board: [] }],
      },
    ],
  };
  savePlayerProfile(profile);
  assert.deepEqual(JSON.parse(store.get(PROFILE_STORAGE_KEY)), profile);
  // setItem ném lần đầu (quota) → thử lại bản compact không replay.
  let calls = 0;
  globalThis.window = {
    localStorage: {
      setItem: (k, v) => {
        calls += 1;
        if (calls === 1) throw new Error('quota');
        store.set(k, v);
      },
    },
  };
  savePlayerProfile(profile);
  const compact = JSON.parse(store.get(PROFILE_STORAGE_KEY));
  assert.equal(compact.history[0].replay, undefined);
  assert.equal(compact.gamesPlayed, 3);
  // Cả hai lần đều ném → nuốt lỗi.
  globalThis.window = {
    localStorage: {
      setItem: () => {
        throw new Error('blocked');
      },
    },
  };
  savePlayerProfile(profile);
  unmockWindow();
  savePlayerProfile(profile); // không window → không ném
});

await check('test-unit-070 [req-eng-006] rebuildReplayFromCommandLog: dựng lại đúng chuỗi apply, log hỏng trả null, encodeBoardSnapshot đủ 16 ô', () => {
  const config = baseConfig({ seed: 'replay-seed' });
  let state = createGame(config);
  const commands = [];
  for (let i = 0; i < 6; i++) {
    const cmd = { type: 'roll' };
    commands.push(cmd);
    state = apply(state, cmd).state;
    const moves = legalMoves(state);
    if (moves.length > 0) {
      const moveCmd = { type: 'move', move: moves[0] };
      commands.push(moveCmd);
      state = apply(state, moveCmd).state;
    }
  }
  const rebuilt = rebuildReplayFromCommandLog({ config, commands });
  assert.ok(rebuilt);
  assert.equal(rebuilt.events[0].kind, 'start');
  assert.equal(rebuilt.events.length, commands.length + 1);
  assert.deepEqual(rebuilt.finalState, state);
  assert.equal(rebuilt.verifiedEnded, state.phase === 'ENDED');
  const cells = encodeBoardSnapshot(state);
  assert.equal(cells.length, 16);
  for (const [zone, progress] of cells) {
    assert.ok(['S', 'T', 'F'].includes(zone));
    assert.equal(typeof progress, 'number');
  }
  // Log hỏng (config thiếu seats) → null qua nhánh catch.
  assert.equal(rebuildReplayFromCommandLog({ config: { diceMode: 'one' }, commands: [{ type: 'roll' }] }), null);
});

await check('test-unit-071 [req-prod-005][req-cli-012] i18n: normalizeLang, tên mặc định đa ngôn ngữ, createLocalizedPlayers, formatGameLog đủ loại', () => {
  assert.equal(normalizeLang('en'), 'en');
  assert.equal(normalizeLang('ru'), 'ru');
  assert.equal(normalizeLang('vn'), 'vn');
  assert.equal(normalizeLang('fr'), 'vn');
  assert.equal(normalizeLang(null), 'vn');
  assert.equal(normalizeLang(undefined), 'vn');
  for (const lang of ['vn', 'en', 'ru']) {
    const t = I18N[lang];
    assert.equal(isDefaultPlayerName(3, t.defaultPlayerYou(t.seatNames[3])), true);
    assert.equal(isDefaultPlayerName(0, t.defaultPlayerBot(t.seatNames[0])), true);
    assert.equal(isDefaultPlayerName(1, t.defaultPlayerHuman(t.seatNames[1])), true);
    assert.equal(isDefaultPlayerName(3, '  '), true);
    assert.equal(isDefaultPlayerName(3, 'Tên riêng'), false);
    const players = createLocalizedPlayers(lang);
    assert.equal(players[3].control, 'human');
    assert.equal(players[0].control, 'bot');
    assert.equal(players[1].control, 'bot');
    assert.equal(players[2].control, 'bot');
    assert.equal(players[3].character, DEFAULT_SEAT_CHARACTERS[3]);
    const custom = createLocalizedPlayers(lang, DEFAULT_SEAT_CHARACTERS, '  An  ', 'casual');
    assert.equal(custom[3].name, 'An');
    assert.equal(custom[0].botDifficulty, 'casual');
  }
  const seat = 0;
  const kinds = [
    [{ kind: 'roll', seat, dice: [3, 4] }, I18N.vn.replayEventRoll('3 & 4')],
    [{ kind: 'deploy', seat }, I18N.vn.moveDeploy],
    [{ kind: 'kick', seat }, I18N.vn.replayEventKick],
    [{ kind: 'finish', seat }, I18N.vn.replayEventFinish],
    [{ kind: 'skip', seat }, I18N.vn.replayEventSkip],
    [{ kind: 'win', seat }, I18N.vn.replayEventWin],
    [{ kind: 'move', seat, steps: 5 }, I18N.vn.moveTrack(5)],
  ];
  for (const [entry, expected] of kinds) {
    assert.equal(formatGameLog('vn', entry), `${I18N.vn.seatNames[seat]}: ${expected}`);
  }
});

await check('test-unit-072 [req-proto-016][ac-31] serverStandingsToRows: giữ hạng server, join snapshot, nhóm a/b/excluded, đồng hạng', () => {
  const game = createGame(baseConfig());
  const standings = [
    { seat: 0, completedPieces: 4, progressPoints: 30, rank: 1, tiedRank: false, forfeited: false, excluded: false },
    { seat: 1, completedPieces: 2, progressPoints: 18, rank: 2, tiedRank: true, forfeited: false, excluded: false },
    { seat: 2, completedPieces: 0, progressPoints: 4, rank: null, tiedRank: true, forfeited: true, excluded: false },
    { seat: 3, completedPieces: 0, progressPoints: 0, rank: null, tiedRank: false, forfeited: false, excluded: true },
  ];
  const rows = serverStandingsToRows(standings, game);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[0].group, 'a');
  assert.equal(rows[0].control, game.players[0].control);
  assert.equal(rows[1].tiedRank, 2, 'đồng hạng thực sự giữ rank');
  assert.equal(rows[1].isTied, true);
  assert.equal(rows[2].group, 'b', 'bỏ cuộc vào nhóm b');
  assert.equal(rows[2].tiedRank, null, 'rank null thì tiedRank null');
  assert.equal(rows[3].group, 'excluded');
  assert.equal(rows[3].isExcluded, true);
  // Ghế không có trong snapshot → control 'off', character 'classic'.
  const empty = createGame(baseConfig());
  empty.players[3] = undefined;
  const fallback = serverStandingsToRows([standings[3]], empty);
  assert.equal(fallback[0].control, 'off');
  assert.equal(fallback[0].character, 'classic');
});

await check('test-unit-073 [req-proto-013] buildOnlineMoveMessage: pieceId toàn cục, die là chỉ số viên 1-based / tổng hai viên, rollId null thành chuỗi rỗng', () => {
  const move = { seat: 2, horseId: 1, pieceId: 9, dieIndices: [0], diceValues: [4], kicks: [], finishes: false };
  const msg = buildOnlineMoveMessage({ move, rollId: 'r1', controllerEpoch: 3, cmdId: 'c1' });
  assert.equal(msg.type, 'move');
  assert.equal(msg.pieceId, 9, 'pieceId = seat*4 + horseId, không phải horseId');
  assert.equal(msg.die, 1, 'dieIndices [0] → viên thứ nhất');
  assert.equal(buildOnlineMoveMessage({ move: { ...move, dieIndices: [1] }, rollId: 'r1', controllerEpoch: 3, cmdId: 'c1b' }).die, 2);
  assert.equal(msg.rollId, 'r1');
  assert.equal(msg.controllerEpoch, 3);
  assert.equal(msg.cmdId, 'c1');
  const two = buildOnlineMoveMessage({ move: { ...move, dieIndices: [0, 1], diceValues: [2, 5] }, rollId: null, controllerEpoch: 0, cmdId: 'c2' });
  assert.equal(two.die, 'sum');
  assert.equal(two.rollId, '');
  const none = buildOnlineMoveMessage({ move: { ...move, dieIndices: [] }, rollId: null, controllerEpoch: 0, cmdId: 'c3' });
  assert.equal(none.die, 1, 'thiếu chỉ số viên thì mặc định viên 1');
});

await check('test-unit-074 [req-prod-004] authClient: config/restore/token cached/ws-ticket/linkGuest/delete/logout với fetch giả', async () => {
  const fetchStub = stubFetch((url) => {
    if (url.endsWith('/api/auth/config')) return jsonResponse({ providers: ['google'], signingReady: true });
    if (url.endsWith('/api/auth/token')) return jsonResponse({ accessToken: 'at1', account: ACCOUNT });
    if (url.endsWith('/api/auth/ws-ticket')) return jsonResponse({ ticket: 'tk1' });
    if (url.endsWith('/api/auth/link-guest')) return jsonResponse({ guestLinked: false });
    if (url.endsWith('/api/auth/delete')) return jsonResponse({});
    if (url.endsWith('/api/auth/logout')) return jsonResponse({});
    throw new Error('unexpected ' + url);
  });
  authClient.configure('https://api.example/', 'guest-1');
  const cfg = await authClient.getConfig();
  assert.deepEqual(cfg.providers, ['google']);
  assert.equal(cfg.signingReady, true);
  assert.ok(fetchStub.calls[0].url.startsWith('https://api.example/api/'), 'bỏ slash cuối khi configure');
  assert.equal(fetchStub.calls[0].init.credentials, 'include');

  const restored = await authClient.restore();
  assert.equal(restored.accessToken, 'at1');
  assert.equal(restored.account.id, 'a1');
  assert.equal(restored.guestLinked, true, 'refresh không có guestLinked thì mặc định true');
  const callsBefore = fetchStub.calls.length;
  assert.equal(await authClient.getAccessToken(), 'at1');
  assert.equal(fetchStub.calls.length, callsBefore, 'token còn hạn không gọi lại');
  assert.equal(await authClient.getWsTicket(), 'tk1');
  const authHeader = fetchStub.calls.find((c) => c.url.endsWith('/ws-ticket')).init.headers.authorization;
  assert.equal(authHeader, 'Bearer at1');
  assert.equal(await authClient.linkGuest('guest-1'), false);
  assert.equal(authClient.getState().guestLinked, false);
  assert.equal(await authClient.deleteAccount(), true);
  assert.equal(authClient.getState().accessToken, null);
  await authClient.logout();
  assert.equal(authClient.getState().account, null);
  fetchStub.restore();

  // getConfig lỗi mạng / không ok → cấu hình rỗng an toàn.
  const bad = stubFetch(() => {
    throw new Error('offline');
  });
  assert.deepEqual(await authClient.getConfig(), { providers: [], signingReady: false });
  bad.restore();
  const notOk = stubFetch(() => jsonResponse({}, false, 500));
  assert.deepEqual(await authClient.getConfig(), { providers: [], signingReady: false });
  assert.equal((await authClient.restore()).accessToken, null);
  assert.equal(await authClient.getWsTicket(), null);
  assert.equal(await authClient.linkGuest('g'), false);
  assert.equal(await authClient.deleteAccount(), false);
  await authClient.logout(); // mạng lỗi vẫn xoá state
  assert.equal(authClient.getState().accessToken, null);
  notOk.restore();

  // Thiếu accessToken/account trong phản hồi → coi như thất bại.
  const partial = stubFetch(() => jsonResponse({ account: ACCOUNT }));
  assert.equal((await authClient.restore()).accessToken, null);
  partial.restore();
});

await check('test-unit-075 [req-prod-004] authClient.login: popup bị chặn, message sai nguồn bị bỏ qua, hết giờ, và gom lệnh trùng', async () => {
  const listeners = {};
  const timers = [];
  let openedUrl = null;
  let openCalls = 0;
  let popup = { close() {} };
  globalThis.window = {
    location: { origin: 'https://page.example' },
    open: (url) => {
      openCalls += 1;
      openedUrl = url;
      return popup;
    },
    setTimeout: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    clearTimeout: () => {},
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    removeEventListener: () => {},
  };
  const fetchStub = stubFetch(() => jsonResponse({ accessToken: 'at2', account: ACCOUNT, guestLinked: true }));
  authClient.configure('https://api.example', 'guest-9');

  // Popup bị chặn.
  popup = null;
  const blocked = await authClient.login('google');
  assert.equal(blocked.error, 'popup_blocked');
  assert.equal(blocked.accessToken, null);

  // Thành công: message đúng nguồn + đúng cửa sổ; login trùng trả cùng promise.
  popup = { close() {} };
  const opensBefore = openCalls;
  const p1 = authClient.login('google');
  const p2 = authClient.login('apple');
  assert.equal(openCalls, opensBefore + 1, 'login đồng thời không mở popup thứ hai');
  assert.ok(openedUrl.includes('provider=google'));
  assert.ok(openedUrl.includes('guestId=guest-9'));
  assert.ok(openedUrl.includes('redirect='));
  const msg = { type: 'zodiacludo:auth', code: 'code-1' };
  listeners.message({ source: {}, origin: 'https://api.example', data: msg }); // sai nguồn cửa sổ
  listeners.message({ source: popup, origin: 'https://evil.example', data: msg }); // sai origin
  listeners.message({ source: popup, origin: 'https://api.example', data: { type: 'khac', code: 'x' } }); // sai loại
  listeners.message({ source: popup, origin: 'https://api.example', data: msg }); // đúng nguồn + đúng loại
  const ok = await p1;
  assert.equal(await p2, ok, 'hai lời gọi login cùng resolve một trạng thái');
  assert.equal(ok.accessToken, 'at2');
  assert.equal(ok.error ?? null, null);
  const body = JSON.parse(fetchStub.calls.at(-1).init.body);
  assert.equal(body.grant_type, 'authorization_code');
  assert.equal(body.code, 'code-1');

  // Hết giờ chờ popup.
  const p3 = authClient.login('google');
  timers.at(-1)();
  const timedOut = await p3;
  assert.equal(timedOut.error, 'timeout');
  assert.equal(timedOut.accessToken, null);
  fetchStub.restore();
  unmockWindow();
});

await check('test-unit-076 [req-cli-002] onlineConfig: ngoài Vite (Node) mọi giá trị mặc định tắt, không ném', () => {
  assert.equal(ONLINE_ENABLED, false);
  assert.equal(ONLINE_WS_BASE, '');
  assert.equal(ONLINE_API_BASE, '');
  assert.equal(ONLINE_CONFIG_READY, false);
});

await check('test-unit-077 [req-cli-004] shared.ts: danh mục 12 con giáp re-export đúng một nguồn từ game/characters', () => {
  assert.deepEqual(SHARED_ZODIAC_IDS, ZODIAC_IDS);
  assert.equal(SHARED_ZODIAC_IDS.length, 12);
});

await check('test-unit-078 [req-cli-006] devicePerf: nhận diện renderer phần mềm, lấy mẫu khung và reset/stop ngoài trận', async () => {
  globalThis.window = { location: { search: '?perf=1' } };
  globalThis.__BUILD_ID__ = 'test';
  let clock = 0;
  const realNow = performance.now.bind(performance);
  performance.now = () => clock;
  const { recordPerfFrame, resetPerf, stopPerf, snapshot } = await import('../src/perf/devicePerf.ts');
  const renderer = {
    getContext: () => ({
      getExtension: () => null,
      getParameter: () => 'SwiftShader',
      RENDERER: 0,
    }),
    getPixelRatio: () => 2,
    info: { render: { calls: 120, triangles: 90000 } },
  };
  // Ngoài trận: không lấy mẫu, snapshot vẫn đọc được.
  recordPerfFrame(renderer, { playing: false, seats: 4, glbReadyPieces: 16 });
  const idle = snapshot();
  assert.equal(idle.playing, false);
  assert.equal(idle.samples, 0);
  // Vào trận: khung 20 ms → fps trung bình ~50, draw call/tam giác ghi nhận.
  for (let i = 0; i < 30; i++) {
    clock += 20;
    recordPerfFrame(renderer, { playing: true, seats: 4, glbReadyPieces: 16 });
  }
  const s = snapshot();
  assert.equal(s.playing, true);
  assert.ok(s.samples > 0);
  assert.ok(Math.abs(s.fpsAvg60s - 50) < 1);
  assert.equal(s.drawCallsMax, 120);
  assert.equal(s.trianglesAvg, 90000);
  assert.equal(s.softwareWebGL, true);
  assert.equal(s.pixelRatio, 2);
  assert.equal(s.renderer, 'SwiftShader');
  resetPerf();
  assert.equal(snapshot().samples, 0);
  stopPerf();
  recordPerfFrame(renderer, { playing: true, seats: 4, glbReadyPieces: 16 });
  assert.equal(snapshot().samples, 0, 'sau stop không lấy mẫu thêm');
  performance.now = realNow;
  unmockWindow();
});

await check('test-unit-079 [req-eng-006] fetchOnlineReplay: 403 → forbidden, lỗi tạm thời thử lại rồi thành công, thân sai → unavailable', async () => {
  const match = { id: 'm1', room_code: 'K7M2QX', dice_mode: 1, rules_version: RULES_VERSION, started_at: 1, ended_at: 2, reason: 'finished', human_winner_seat: 0, replay_expires_at: null };
  let calls = 0;
  const flaky = stubFetch(() => {
    calls += 1;
    if (calls === 1) return jsonResponse({}, false, 503);
    return jsonResponse({ match, events: [] });
  });
  const ok = await fetchOnlineReplay('https://api.example/', 'm1', { attempts: 2, delayMs: 1 });
  assert.equal(ok.ok, true);
  assert.equal(calls, 2);
  flaky.restore();
  const forbidden = stubFetch(() => jsonResponse({}, false, 403));
  const f = await fetchOnlineReplay('https://api.example', 'm1', { attempts: 3, delayMs: 1 });
  assert.deepEqual(f, { ok: false, reason: 'forbidden' });
  forbidden.restore();
  const badBody = stubFetch(() => jsonResponse({ events: [] }));
  assert.deepEqual(await fetchOnlineReplay('https://api.example', 'm1'), { ok: false, reason: 'unavailable' });
  badBody.restore();
  const offline = stubFetch(() => {
    throw new Error('offline');
  });
  assert.deepEqual(await fetchOnlineReplay('https://api.example', 'm1'), { ok: false, reason: 'unavailable' });
  offline.restore();
});

await check('test-unit-080 [req-eng-006][req-proto-016] buildOnlineReplay: từ chối sai rules_version/thiếu seed/JSON hỏng; lệch standings hoặc người thắng → verified=false', () => {
  const matchRow = {
    id: 'm1',
    room_code: 'K7M2QX',
    dice_mode: 1,
    rules_version: RULES_VERSION,
    started_at: 1000,
    ended_at: 2000,
    reason: 'human_finished',
    human_winner_seat: 0,
    ranking_eligible: 1,
    replay_expires_at: null,
  };
  const ev = (seq, type, payload, at = 1000 + seq) => ({ seq, type, at, payload: JSON.stringify(payload) });
  const endPayload = {
    seed: 'seed-online',
    winnerSeat: 0,
    reason: 'human_finished',
    standings: [
      { seat: 0, completedPieces: 0, progressPoints: 3, rank: 1, tiedRank: false, forfeited: false, excluded: false },
      { seat: 1, completedPieces: 0, progressPoints: 1, rank: 2, tiedRank: false, forfeited: false, excluded: true },
    ],
  };
  const rows = [
    ev(1, 'matchstarted', { diceMode: 'one', firstSeat: 0 }),
    ev(2, 'playerjoined', { seat: 0, displayName: 'An' }),
    ev(3, 'rolled', { seat: 0 }),
    ev(4, 'matchended', endPayload),
  ];
  const ok = buildOnlineReplay(matchRow, rows, 0);
  assert.ok(ok);
  assert.equal(ok.record.mode, 'bot');
  assert.equal(ok.events[0].kind, 'start');
  assert.ok(ok.events.length >= 3);
  assert.equal(ok.matchended.rankingEligible, true);
  // Sai rules_version / thiếu seed / payload JSON hỏng → null.
  assert.equal(buildOnlineReplay({ ...matchRow, rules_version: '0.9.0' }, rows), null);
  assert.equal(buildOnlineReplay(matchRow, [ev(1, 'matchended', {})]), null);
  assert.equal(buildOnlineReplay(matchRow, [{ seq: 1, type: 'rolled', at: 1, payload: '{broken' }]), null);
  // Lệch hạng server so với dựng lại → verified=false.
  const tampered = rows.map((r) =>
    r.type === 'matchended'
      ? ev(4, 'matchended', { ...endPayload, standings: endPayload.standings.map((s) => (s.seat === 0 ? { ...s, rank: 3 } : s)) })
      : r
  );
  assert.equal(buildOnlineReplay(matchRow, tampered, 0).verified, false);
  // Người thắng lệch giữa matchRow và matchended → verified=false.
  const wrongWinner = rows.map((r) => (r.type === 'matchended' ? ev(4, 'matchended', { ...endPayload, winnerSeat: 2 }) : r));
  assert.equal(buildOnlineReplay(matchRow, wrongWinner, 0).verified, false);
});

await check('test-unit-081 [req-proto-013][req-sec-011] netClient: lỗi terminal ngắt hẳn, lỗi resync xin snapshot, welcome kèm snapshot, reconnect có token', () => {
  class MockWebSocket {
    constructor(url, protocol) {
      this.url = url;
      this.protocol = protocol;
      this.readyState = 1;
      this.sent = [];
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() {
      this.readyState = 3;
    }
    emitOpen() {
      this.onopen?.({});
    }
    emitMessage(obj) {
      this.onmessage?.({ data: JSON.stringify(obj) });
    }
  }
  const make = (extra = {}) => {
    let ws = null;
    const snapshots = [];
    const client = new ZodiacNetClient({
      wsBaseUrl: 'wss://api.example',
      roomCode: 'k7m2qx',
      intent: 'create',
      clientVersion: '1.2.0',
      webSocketFactory: (url, proto) => {
        ws = new MockWebSocket(url, proto);
        return ws;
      },
      onSnapshot: (s) => snapshots.push(s),
      now: () => 1000,
      random: () => 0.5,
      ...extra,
    });
    client.connect();
    ws.emitOpen();
    return { client, ws, snapshots };
  };
  // URL không chứa token (req-sec-011).
  const a = make();
  assert.equal(a.ws.url.includes('token'), false);
  assert.equal(a.ws.protocol, PROTOCOL_SUBPROTOCOL);
  a.ws.emitMessage({ v: 2, type: 'welcome', matchId: 'm1', seat: 0, seq: 1, resumeToken: 'rt', room: {} });
  assert.equal(a.client.getStatus(), 'connected');
  // Lỗi resync → xin snapshot lại.
  a.ws.emitMessage({ v: 2, type: 'error', code: 'stale_roll', message: 'stale' });
  assert.equal(a.ws.sent.at(-1).type, 'requestsnapshot');
  // Lỗi terminal → ngắt hẳn, lệnh sau đó không được nhận.
  a.ws.emitMessage({ v: 2, type: 'error', code: 'room_closed', message: 'closed' });
  assert.equal(a.client.getStatus(), 'disconnected');
  assert.equal(a.client.sendCommand({ v: 2, type: 'roll', cmdId: 'c9' }), null);
  // Welcome kèm snapshot: seq lấy theo snapshot, onSnapshot được gọi.
  const b = make();
  b.ws.emitMessage({
    v: 2,
    type: 'welcome',
    matchId: 'm2',
    seat: 1,
    seq: 1,
    resumeToken: 'rt2',
    room: {},
    snapshot: { seq: 7, room: { code: 'K7M2QX' } },
  });
  assert.equal(b.client.getLastReceivedSeq(), 7);
  assert.equal(b.snapshots.length, 1);
  assert.equal(b.client.getSeat(), 1);
  assert.equal(b.client.getResumeToken(), 'rt2');
  assert.equal(b.client.getMatchId(), 'm2');
  // Mất kết nối bất thường khi đã có resume token → reconnecting.
  b.ws.onclose?.({ code: 1006 });
  assert.equal(b.client.getStatus(), 'reconnecting');
  // Chưa join gì thì mất kết nối → disconnected, không reconnect.
  const c = make();
  c.ws.onclose?.({ code: 1006 });
  assert.equal(c.client.getStatus(), 'disconnected');
  // Đồng hồ hiển thị dùng offset server, không tự gây timeout.
  b.ws.emitMessage({ v: 2, type: 'pong', serverTime: 1500, t: 1000 });
  assert.ok(b.client.getClockOffsetMs() > 0);
  assert.equal(b.client.getRemainingMs(1000), 0);
});


await check('test-unit-090 [req-cli-001] stack client theo adr-0001/adr-0049: react19+ts strict+vite+three+tailwind, i18n/rules noi bo, oxlint, bot main thread', () => {
  const readRel = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const pkg = JSON.parse(readRel('package.json'));
  const tsconfig = JSON.parse(readRel('tsconfig.json'));
  const oxlintrc = JSON.parse(readRel('.oxlintrc.json'));
  const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };

  // Runtime va build stack dung nhu dac ta da chot
  assert.match(pkg.dependencies.react, /^\^?19\./, 'react 19 trong dependencies');
  assert.ok(pkg.dependencies['react-dom'] && pkg.dependencies.three, 'react-dom va three co trong dependencies');
  for (const dev of ['vite', 'typescript', 'tailwindcss', '@tailwindcss/vite', '@playwright/test', 'oxlint']) {
    assert.ok(pkg.devDependencies[dev], `${dev} co trong devDependencies`);
  }
  // Khong keo lai cac thu vien bi adr-0001/adr-0049 loai tru
  for (const banned of ['@react-three/fiber', '@react-three/drei', 'gsap', 'zustand', 'i18next', 'vitest', '@zodiac/rules']) {
    assert.ok(!(banned in allDeps), `${banned} khong duoc xuat hien trong dependencies`);
  }
  assert.equal(tsconfig.compilerOptions.strict, true);
  assert.equal(tsconfig.compilerOptions.noEmit, true);
  assert.equal(oxlintrc.categories.correctness, 'error');
  assert.ok(pkg.scripts.typecheck.includes('tsc --noEmit'));
  assert.ok(pkg.scripts.lint.includes('oxlint') && pkg.scripts.lint.includes('--deny-warnings'));
  assert.ok(pkg.scripts.test.includes('node tests/'), 'unit test chay bang script node, khong vitest/node --test');
  assert.equal(pkg.scripts['test:sim'], 'node tests/sim.test.mjs');
  assert.ok(pkg.scripts['check:adr'], 'co cong check:adr trong scripts');

  // Engine dung chung tai src/game/rules.ts, khong phai package packages/rules, khong phu thuoc UI
  assert.ok(!existsSync(new URL('../packages/rules', import.meta.url)), 'khong co packages/rules');
  const rulesSrc = readRel('src/game/rules.ts');
  assert.ok(!/from\s+['"](?:react|three)['"]/.test(rulesSrc), 'rules.ts khong import react/three');
  assert.ok(!/from\s+['"]@zodiac\/rules['"]/.test(readRel('src/hooks/useGameSession.ts')), 'client import rules.ts noi bo');

  // Tai lieu active (bo blockquote va lich su thay doi) khong con tuyen bo stack/bot worker cu
  const activeText = (rel) => {
    const out = [];
    let inHistory = false;
    for (const line of readRel(rel).replace(/\r\n/g, '\n').split('\n')) {
      if (line.startsWith('## lịch sử thay đổi')) { inHistory = true; continue; }
      if (line.startsWith('## ') && inHistory) inHistory = false;
      if (inHistory || line.trim().startsWith('>')) continue;
      out.push(line);
    }
    return out.join('\n');
  };
  const doc02 = activeText('docs/02-architecture-overview.md');
  assert.ok(!/\bzustand\b|bot worker|@zodiac\/rules/i.test(doc02), 'docs/02 active khong con zustand/bot worker/@zodiac/rules');
  assert.ok(doc02.includes('src/game/rules.ts') && doc02.toLowerCase().includes('main thread'), 'docs/02 ghi rules.ts va main thread');

  const doc21 = activeText('docs/21-client-architecture.md');
  const stackSec = doc21.slice(doc21.indexOf('## stack'), doc21.indexOf('## kiến trúc'));
  for (const s of ['react 19', 'typescript strict', 'three.js', 'tailwind css 4', 'oxlint']) {
    assert.ok(stackSec.toLowerCase().includes(s.toLowerCase()), `docs/21 stack ghi ${s}`);
  }
  assert.ok(!/\bvitest\b|\bi18next\b|\bzustand\b/.test(stackSec), 'docs/21 stack khong con vitest/i18next/zustand');
  assert.ok(doc21.includes('adr-0049'), 'docs/21 dan chieu adr-0049 cho bot main thread');

  const doc22 = activeText('docs/22-3d-assets.md');
  assert.ok(!/\bgsap\b/i.test(doc22), 'docs/22 khong con khai bao gsap');
  assert.ok(doc22.includes('exp(-6 * dt)'), 'docs/22 ghi nen suy camera thuc te cua three.js');

  const doc01 = activeText('docs/01-product-spec.md');
  assert.ok(!/\bi18next\b/i.test(doc01), 'docs/01 req-prod-005 dung i18n noi bo, khong i18next');

  const adrDir = new URL('../docs/adr/', import.meta.url);
  const f49 = readdirSync(adrDir).find((f) => /^ADR-0049-.*\.md$/.test(f));
  assert.ok(f49, 'ADR-0049 ton tai');
  const lines49 = readRel(`docs/adr/${f49}`).split('\n');
  assert.ok(lines49[4].startsWith('| approved |'), 'ADR-0049 o trang thai approved');
});

await check('test-unit-092 [DIA-189][req-proto-007] netClient: reconnect backoff resets only after welcome, not on open (src/game/netClient.ts)', () => {
  class MockWebSocket {
    constructor(url, protocol) {
      this.url = url;
      this.protocol = protocol;
      this.readyState = 1;
      this.sent = [];
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() {
      this.readyState = 3;
    }
    emitOpen() {
      this.onopen?.({});
    }
    emitMessage(obj) {
      this.onmessage?.({ data: JSON.stringify(obj) });
    }
  }
  const originalSetTimeout = globalThis.setTimeout;
  let clock = 1000;
  const scheduled = [];
  globalThis.setTimeout = (fn, delay) => {
    scheduled.push({ fn, delay });
    return scheduled.length;
  };
  let current = null;
  const sockets = [];
  const client = new ZodiacNetClient({
    wsBaseUrl: 'wss://api.example',
    roomCode: 'k7m2qx',
    intent: 'join',
    clientVersion: '1.2.0',
    resumeToken: 'rt',
    webSocketFactory: (url, proto) => {
      current = new MockWebSocket(url, proto);
      sockets.push(current);
      return current;
    },
    now: () => clock,
    random: () => 0.5,
  });
  try {
    client.connect();
    current.emitOpen();
    current.emitMessage({ v: 2, type: 'error', code: 'rate_limited', message: 'slow down' });
    current.onclose?.({ code: 1006 });
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0].delay, 1000);
    clock += 1000;
    scheduled[0].fn();
    current.emitOpen();
    assert.equal(sockets.length, 2);
    current.onclose?.({ code: 1006 });
    assert.equal(scheduled.length, 2);
    assert.equal(scheduled[1].delay, 2000, 'non-terminal rejected handshake must not restart backoff');
    clock += 2000;
    scheduled[1].fn();
    current.emitOpen();
    current.emitMessage({ v: 2, type: 'welcome', matchId: 'm1', seat: 0, seq: 1, resumeToken: 'rt', room: {} });
    assert.equal(client.getStatus(), 'connected');
    current.onclose?.({ code: 1006 });
    assert.equal(scheduled.length, 3);
    assert.equal(scheduled[2].delay, 1000, 'welcome resets backoff');
  } finally {
    client.disconnect();
    globalThis.setTimeout = originalSetTimeout;
  }
});

check('test-unit-093 [DIA-189][req-cli-015] cold-start notice wiring and dead-prop cleanup in App (src/App.tsx)', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const hook = readFileSync(new URL('../src/hooks/useOnlineRoom.ts', import.meta.url), 'utf8');
  const overlays = readFileSync(new URL('../src/components/ScreenOverlays.tsx', import.meta.url), 'utf8');
  const lobby = readFileSync(new URL('../src/components/screens/LobbyScreen.tsx', import.meta.url), 'utf8');
  const hud = readFileSync(new URL('../src/components/PlayingHud.tsx', import.meta.url), 'utf8');
  assert.ok(hook.includes('WAKING_NOTICE_DELAY_MS'), 'hook uses the shared 3.5s delay');
  assert.ok(hook.includes('serverWaking'), 'hook exposes serverWaking');
  assert.ok(app.includes('serverWaking={online.serverWaking}'), 'App wires serverWaking from hook');
  assert.ok(!app.includes('serverWaking={false}'), 'no hardcoded serverWaking');
  assert.ok(!app.includes('onConfigureRoomSeat={noop}'), 'no dead onConfigureRoomSeat prop');
  assert.ok(!app.includes('rollingAnim={false}'), 'no dead rollingAnim prop');
  assert.ok(!overlays.includes('onConfigureRoomSeat'), 'ScreenOverlays drops dead prop');
  assert.ok(!lobby.includes('onConfigureRoomSeat'), 'LobbyScreen drops dead prop');
  assert.ok(!hud.includes('rollingAnim'), 'PlayingHud drops dead prop');
  assert.ok(lobby.includes('serverWaking'), 'LobbyScreen shows waking notice');
});

check('test-unit-094 [DIA-184][req-proto-015] App forwards the ready boolean and LobbyScreen drops the misleading aria-pressed (src/App.tsx)', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const lobby = readFileSync(new URL('../src/components/screens/LobbyScreen.tsx', import.meta.url), 'utf8');
  assert.ok(!app.includes('void ready'), 'handleSetReady no longer discards the ready argument');
  assert.ok(
    app.includes("type: 'ready', cmdId: '', characterId: character, ready })"),
    'handleSetReady sends the requested ready flag'
  );
  assert.ok(lobby.includes('onSetRoomReady(!myReady)'), 'lobby toggles readiness both ways');
  assert.ok(!lobby.includes('aria-pressed={myReady}'), 'action button does not claim toggle state');
  assert.ok(lobby.includes('myReady ? t.lobbyNotReadyBtn : t.lobbyReadyBtn'), 'both action labels remain reachable');
});

console.log(`\n${passed} client logic tests passed`);