/**
 * DIA-141 / test-perf-004: what one online room costs on Cloudflare Durable Objects,
 * measured on the real RoomDurableObject with an instrumented storage.
 *
 * For every client frame the room persists its state and re-arms the single alarm slot,
 * so the frame costs one `storage.put` (room_state_v2) plus one `storage.setAlarm`.
 * Cloudflare bills both as SQLite rows written (docs: pricing footnote 3) and bills
 * incoming WebSocket messages at a 20:1 ratio for compute requests (footnote 2).
 *
 * Usage:
 *   node scripts/measure-room-cost.mjs [--out reports/room-cost-2026-12-26.json]
 *
 * Exports measureRoomCost() and computeBudget() so tests/assumptions.test.mjs can
 * recompute the numbers instead of trusting the committed JSON.
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES_VERSION, legalMoves } from '../src/game/rules.ts';
import { RoomDurableObject } from '../workers/room/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function instrumentedRoom(code, counter) {
  const store = new Map();
  const alarms = [];
  const state = {
    storage: {
      get: async (key) => {
        counter.gets += 1;
        return store.get(key);
      },
      put: async (key, value) => {
        counter.puts += 1;
        counter.putBytes += JSON.stringify(value).length;
        store.set(key, value);
      },
      delete: async (key) => {
        counter.deletes += 1;
        store.delete(key);
      },
      deleteAll: async () => {
        counter.deletes += 1;
        store.clear();
      },
      setAlarm: async (at) => {
        counter.setAlarms += 1;
        alarms.push(at);
      },
    },
    blockConcurrencyWhile: async (fn) => fn(),
  };
  const env = {
    CHAT_ENABLED: 'true',
    DB: {
      prepare: () => ({
        bind() {
          return this;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
      batch: async () => [],
    },
  };
  return { room: new RoomDurableObject(state, env), store, alarms };
}

function makeSocket(code, connectionId, sent) {
  return {
    send: (data) => sent.push(JSON.parse(data)),
    close: () => {},
    deserializeAttachment: () => ({ connectionId, roomCode: code, clientIpKey: `ip-${connectionId}` }),
  };
}

/**
 * Drives a 4-human, 2-dice room through setup plus `turns` full turns (roll + move) and
 * one ping/snapshot/chat, recording puts, setAlarms and handler time per frame type.
 * 200 turns is enough for the 256-entry cmdId dedupe window to fill, i.e. the steady
 * state size of room_state_v2 during a long match (p50 is ~1125 turns in test-sim-002).
 */
export async function measureRoomCost({ turns = 200 } = {}) {
  const code = 'MEAS23';
  const counter = { gets: 0, puts: 0, deletes: 0, setAlarms: 0, putBytes: 0 };
  const { room, store } = instrumentedRoom(code, counter);
  const nowRef = { now: 1_700_000_000_000 };
  const realNow = Date.now;
  Date.now = () => nowRef.now;

  const frames = new Map();
  const record = async (type, fn) => {
    const before = { ...counter };
    const started = process.hrtime.bigint();
    await fn();
    const handlerMs = Number(process.hrtime.bigint() - started) / 1e6;
    const entry = frames.get(type) ?? { type, count: 0, puts: 0, setAlarms: 0, putBytes: 0, handlerMs: [] };
    entry.count += 1;
    entry.puts += counter.puts - before.puts;
    entry.setAlarms += counter.setAlarms - before.setAlarms;
    entry.putBytes += counter.putBytes - before.putBytes;
    entry.handlerMs.push(handlerMs);
    frames.set(type, entry);
  };

  try {
    const sockets = ['A', 'B', 'C', 'D'].map((label, seat) => {
      const sent = [];
      return { label, seat, sent, ws: makeSocket(code, `conn-${label}`, sent) };
    });
    const send = (socket, payload) => room.webSocketMessage(socket.ws, JSON.stringify({ v: 2, ...payload }));

    await record('hello', () =>
      send(sockets[0], {
        type: 'hello',
        roomCode: code,
        intent: 'create',
        guestId: 'g-a',
        clientVersion: '1.1.0',
        rulesVersion: RULES_VERSION,
        displayName: 'A',
      }),
    );
    for (let seat = 1; seat < sockets.length; seat += 1) {
      await record('hello', () =>
        send(sockets[seat], {
          type: 'hello',
          roomCode: code,
          intent: 'join',
          guestId: `g-${sockets[seat].label.toLowerCase()}`,
          clientVersion: '1.1.0',
          rulesVersion: RULES_VERSION,
          displayName: sockets[seat].label,
        }),
      );
    }
    const characters = ['ty', 'dan', 'mao', 'thin'];
    for (let seat = 0; seat < sockets.length; seat += 1) {
      await record('ready', () =>
        send(sockets[seat], { type: 'ready', cmdId: `rd-${seat}`, characterId: characters[seat] }),
      );
    }
    await record('updatesettings', () =>
      send(sockets[0], { type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 0 } }),
    );
    await record('startmatch', () => send(sockets[0], { type: 'startmatch', cmdId: 'st-1' }));

    const stateAtStart = JSON.stringify(store.get('room_state_v2')).length;

    let guard = 0;
    let rolls = 0;
    let moves = 0;
    while (moves < turns && guard < turns * 12) {
      guard += 1;
      const snap = room.core.buildSnapshotPayload();
      const gs = snap.gameState;
      if (!gs) break;
      const socket = sockets[gs.currentSeat];
      if (gs.phase === 'ROLL') {
        nowRef.now += 4_000;
        await record('roll', () =>
          send(socket, { type: 'roll', cmdId: `r-${guard}`, controllerEpoch: snap.controllerEpoch[gs.currentSeat] }),
        );
        rolls += 1;
      } else if (gs.phase === 'MOVE') {
        const option = legalMoves(gs)[0];
        if (!option) break;
        const die = option.dieIndices.length === 2 ? 'sum' : option.dieIndices[0] + 1;
        nowRef.now += 4_000;
        await record('move', () =>
          send(socket, {
            type: 'move',
            cmdId: `m-${guard}`,
            rollId: String(gs.roll.id),
            controllerEpoch: snap.controllerEpoch[gs.currentSeat],
            pieceId: option.pieceId,
            die,
          }),
        );
        moves += 1;
      } else {
        break;
      }
    }

    // Steady-state warm-up, not recorded as a frame: the turn loop only touches the active seat,
    // so the idle seats' heartbeat deadlines sit in the past, and a batch that only appends chat
    // deliberately does not re-arm a past deadline (workers/room/index.ts) — which made "one
    // setAlarm per frame" depend on how the dice landed. Matches the four-clients-ping-20s load
    // model that computeBudget prices.
    for (const s of sockets) {
      await send(s, { type: 'ping', t: nowRef.now });
    }
    nowRef.now += 1_000;
    await record('ping', () => send(sockets[0], { type: 'ping', t: nowRef.now }));
    nowRef.now += 1_000;
    await record('requestsnapshot', () => send(sockets[1], { type: 'requestsnapshot', fromSeq: 0 }));
    nowRef.now += 1_000;
    await record('chat', () => send(sockets[0], { type: 'chat', cmdId: 'chat-1', text: 'xin chao' }));

    const stateAtEnd = JSON.stringify(store.get('room_state_v2')).length;
    const summary = [...frames.values()]
      .map((entry) => ({
        type: entry.type,
        count: entry.count,
        putsPerFrame: round(entry.puts / entry.count, 3),
        setAlarmsPerFrame: round(entry.setAlarms / entry.count, 3),
        rowsWrittenPerFrame: round((entry.puts + entry.setAlarms) / entry.count, 3),
        putBytesAvg: Math.round(entry.putBytes / entry.count),
        handlerMsMedian: round(median(entry.handlerMs), 3),
        handlerMsMax: round(Math.max(...entry.handlerMs), 3),
      }))
      .sort((a, b) => a.type.localeCompare(b.type));

    return {
      turnsPlayed: { rolls, moves },
      stateBytesAtMatchStart: stateAtStart,
      stateBytesAfterTurns: stateAtEnd,
      frames: summary,
    };
  } finally {
    Date.now = realNow;
  }
}

/**
 * Free-plan budget for the reference load (100 rooms) from the official limits in
 * config/free-plan-limits.json plus the measured rows written per frame.
 */
export function computeBudget(limits, measured) {
  const free = limits.durableObjectsFree;
  const paid = limits.durableObjectsPaid;
  const workersFree = limits.workersFree;
  const workersPaid = limits.workersPaid;
  const load = limits.referenceLoad;
  const memoryGb = limits.roomObject.memoryGb;

  const rowsPerFrame = Math.max(
    ...measured.frames.filter((f) => f.type !== 'hello').map((f) => f.rowsWrittenPerFrame),
  );
  // Budget arithmetic uses the conservative config value so the committed report is
  // deterministic across machines; the measured handler time is kept as evidence.
  const handlerMsPerFrame = load.handlerMsPerFrameForBudget;

  const messagesPerRoomPerMinute = load.messagesPerRoomPerMinute;
  const rooms = load.rooms;
  const rowsPerRoomPerMinute = messagesPerRoomPerMinute * rowsPerFrame;
  const rowsPerDayAt100Rooms = rowsPerRoomPerMinute * rooms * 1440;
  const rowsQuotaLastsMinutes = free.rowsWrittenPerDay / (rowsPerRoomPerMinute * rooms);

  // Four connected clients ping every 20 s (PING_INTERVAL_MS), so a room with no moves
  // still writes rows: 4 x 3 = 12 pings/min.
  const pingOnlyMessagesPerRoomPerMinute = (4 * 60) / 20;
  const pingOnlyRowsPerRoomPerMinute = pingOnlyMessagesPerRoomPerMinute * rowsPerFrame;
  const pingOnlyQuotaLastsMinutes = free.rowsWrittenPerDay / (pingOnlyRowsPerRoomPerMinute * rooms);

  const doRequestsPerRoomPerMinute = messagesPerRoomPerMinute / free.websocketMessageBillingRatio;
  const doRequestsPerDayAt100Rooms = doRequestsPerRoomPerMinute * rooms * 1440;
  const doRequestsQuotaLastsHours = free.requestsPerDay / (doRequestsPerRoomPerMinute * rooms) / 60;

  const workerRequestsPerDayAt100Rooms = load.workerRequestsPerRoomPerMinute * rooms * 1440;
  const workerRequestsQuotaLastsHours =
    workersFree.requestsPerDay / (load.workerRequestsPerRoomPerMinute * rooms) / 60;

  const activeFraction = (messagesPerRoomPerMinute * handlerMsPerFrame) / 60_000;
  const durationGbSecondsPerDayAt100Rooms = activeFraction * 86_400 * memoryGb * rooms;
  const durationShareOfQuotaPct = (durationGbSecondsPerDayAt100Rooms / free.durationGbSecondsPerDay) * 100;
  const durationShareAtDesignTarget = load.durationShareTarget * 86_400 * memoryGb * rooms;

  const perDay = (rows) => rows * 30;
  const overage = (used, included, ratePerMillion) =>
    used > included ? round(((used - included) / 1_000_000) * ratePerMillion) : 0;

  const paidMonthlyAt100Rooms24x7 = {
    subscriptionUsd: paid.minimumMonthlyUsd ?? workersPaid.minimumMonthlyUsd,
    doRequestsUsd: overage(
      perDay(doRequestsPerDayAt100Rooms),
      paid.requestsIncludedPerMonth,
      paid.requestsOverageUsdPerMillion,
    ),
    doDurationUsd: overage(
      perDay(durationGbSecondsPerDayAt100Rooms),
      paid.durationIncludedGbSecondsPerMonth,
      paid.durationOverageUsdPerMillionGbSeconds,
    ),
    doRowsWrittenUsd: overage(
      perDay(rowsPerDayAt100Rooms),
      paid.rowsWrittenIncludedPerMonth,
      paid.rowsWrittenOverageUsdPerMillion,
    ),
    workerRequestsUsd: overage(
      perDay(workerRequestsPerDayAt100Rooms),
      workersPaid.requestsIncludedPerMonth,
      workersPaid.requestsOverageUsdPerMillion,
    ),
  };
  const paidMonthlyTotalUsd = round(
    paidMonthlyAt100Rooms24x7.subscriptionUsd +
      paidMonthlyAt100Rooms24x7.doRequestsUsd +
      paidMonthlyAt100Rooms24x7.doDurationUsd +
      paidMonthlyAt100Rooms24x7.doRowsWrittenUsd +
      paidMonthlyAt100Rooms24x7.workerRequestsUsd,
  );
  const paidRowsIncludedMinutesPerDayAt100Rooms =
    paid.rowsWrittenIncludedPerMonth / 30 / (rowsPerRoomPerMinute * rooms);

  const sensitivity = [27, 32, 40, 42, 52].map((rate) => ({
    messagesPerRoomPerMinute: rate,
    freeRowsWrittenQuotaLastsMinutes: round(free.rowsWrittenPerDay / (rate * rowsPerFrame * rooms), 1),
  }));

  return {
    inputs: {
      rowsWrittenPerFrame: round(rowsPerFrame, 3),
      handlerMsPerFrame,
      messagesPerRoomPerMinute,
      workerRequestsPerRoomPerMinute: load.workerRequestsPerRoomPerMinute,
      rooms,
    },
    freePlanAt100Rooms: {
      rowsWrittenPerRoomPerMinute: round(rowsPerRoomPerMinute, 2),
      rowsWrittenPerDay: rowsPerDayAt100Rooms,
      rowsWrittenQuotaPerDay: free.rowsWrittenPerDay,
      rowsWrittenQuotaMultipleOfLimit: round(rowsPerDayAt100Rooms / free.rowsWrittenPerDay, 1),
      rowsWrittenQuotaLastsMinutes: round(rowsQuotaLastsMinutes, 1),
      pingOnlyRowsPerRoomPerMinute: round(pingOnlyRowsPerRoomPerMinute, 2),
      pingOnlyQuotaLastsMinutes: round(pingOnlyQuotaLastsMinutes, 1),
      oneHourBurstRowsWritten: rowsPerRoomPerMinute * rooms * 60,
      pingOnlyOneHourBurstRowsWritten: pingOnlyRowsPerRoomPerMinute * rooms * 60,
      doRequestsPerDay: doRequestsPerDayAt100Rooms,
      doRequestsQuotaLastsHours: round(doRequestsQuotaLastsHours, 2),
      doRequestsQuotaLastsMinutesIfCounted1to1: round(
        free.requestsPerDay / (messagesPerRoomPerMinute * rooms),
        1,
      ),
      workerRequestsPerDay: workerRequestsPerDayAt100Rooms,
      workerRequestsQuotaLastsHours: round(workerRequestsQuotaLastsHours, 2),
      durationActiveFractionPct: round(activeFraction * 100, 4),
      durationGbSecondsPerDay: round(durationGbSecondsPerDayAt100Rooms, 1),
      durationQuotaPerDay: free.durationGbSecondsPerDay,
      durationShareOfQuotaPct: round(durationShareOfQuotaPct, 1),
      durationGbSecondsPerDayAtDesignTarget: round(durationShareAtDesignTarget, 1),
    },
    breakEvenRooms24x7OnFreePlan: {
      rowsWritten: round(free.rowsWrittenPerDay / 1440 / rowsPerRoomPerMinute, 2),
      doRequests: round(free.requestsPerDay / 1440 / doRequestsPerRoomPerMinute, 1),
      workerRequests: round(workersFree.requestsPerDay / 1440 / load.workerRequestsPerRoomPerMinute, 1),
      duration: round(free.durationGbSecondsPerDay / (activeFraction * 86_400 * memoryGb), 0),
    },
    paidPlanAt100Rooms24x7: {
      ...paidMonthlyAt100Rooms24x7,
      totalUsd: paidMonthlyTotalUsd,
      includedRowsWrittenMinutesPerDayAt100Rooms: round(paidRowsIncludedMinutesPerDayAt100Rooms, 0),
    },
    sensitivity,
  };
}

export function loadLimits() {
  return JSON.parse(readFileSync(path.join(root, 'config/free-plan-limits.json'), 'utf8'));
}

function commitSha() {
  try {
    return execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export function buildAssumptions(budget) {
  const f = budget.freePlanAt100Rooms;
  const paid = budget.paidPlanAt100Rooms24x7;
  const be = budget.breakEvenRooms24x7OnFreePlan;
  return [
    {
      id: 'a-001',
      claim: '100 phòng đồng thời vừa gói miễn phí của Cloudflare',
      status: 'refuted',
      verdict:
        `Sai cho tải liên tục: ở ${budget.inputs.messagesPerRoomPerMinute} khung/phòng/phút, 100 phòng cần ` +
        `${f.rowsWrittenPerDay.toLocaleString('en-US')} rows written/ngày = ${f.rowsWrittenQuotaMultipleOfLimit}× hạn mức ` +
        `${f.rowsWrittenQuotaPerDay.toLocaleString('en-US')}/ngày; hạn mức hết sau ${f.rowsWrittenQuotaLastsMinutes} phút. ` +
        `Chỉ riêng ping 20 giây (12 khung/phút/phòng) đã hết hạn mức sau ${f.pingOnlyQuotaLastsMinutes} phút và một burst ` +
        `1 giờ cần ${f.pingOnlyOneHourBurstRowsWritten.toLocaleString('en-US')} rows written. Request DO (tỷ lệ 20:1) hết ` +
        `hạn mức sau ${f.doRequestsQuotaLastsHours} giờ, request Worker sau ${f.workerRequestsQuotaLastsHours} giờ. ` +
        `Duration đạt: ${f.durationGbSecondsPerDay} GB-s/ngày = ${f.durationShareOfQuotaPct}% hạn mức ` +
        `${f.durationQuotaPerDay.toLocaleString('en-US')} GB-s/ngày (ngân sách ${budget.inputs.handlerMsPerFrame} ms/khung, đo ~2,6 ms). ` +
        `Gói miễn phí chịu được tối đa ${be.rowsWritten} phòng chạy 24/7 theo rows written.`,
      consequence:
        `risk-001 (chi phí) là thật, không chỉ là rủi ro: trên Workers Paid tối thiểu $${paid.subscriptionUsd}/tháng; ` +
        `100 phòng 24/7 ở 40 khung/phút ước tính $${paid.totalUsd}/tháng (rows written $${paid.doRowsWrittenUsd}, ` +
        `request Worker $${paid.workerRequestsUsd}, request DO $${paid.doRequestsUsd}, duration $${paid.doDurationUsd}); ` +
        `hạn mức rows written của gói Paid chỉ chứa ${paid.includedRowsWrittenMinutesPerDayAt100Rooms} phút/ngày ở 100 phòng.`,
      decisionNeeded:
        'Owner chốt: (1) chuyển Workers Paid (tối thiểu $5/tháng; ~$304/tháng nếu 100 phòng chạy 24/7 với mức ghi hiện tại), ' +
        'hoặc (2) giữ gói miễn phí và hạ trần đồng thời về mức vừa ngân sách, hoặc (3) giảm lượng ghi trước (ping không ' +
        'persist, gộp alarm, bỏ ghi full state mỗi khung). Không tự đổi ngưỡng 100 phòng.',
      evidence: ['config/free-plan-limits.json', 'reports/room-cost-2026-12-26.json', 'docs/32-backend-architecture.md'],
    },
    {
      id: 'a-002',
      claim: 'điện thoại tầm thấp tham chiếu (Samsung Galaxy S10+) đạt 30 fps với 16 quân instanced',
      status: 'confirmed',
      verdict:
        'Đã kiểm chứng trên thiết bị thật: Samsung Galaxy S10+ (Android 12, Chrome, Adreno 640), mức chất lượng cao, ' +
        '16/16 GLB, build 0d4ff2bd20fe (2026-12-25): 59,88 fps ≥ 30, 107 draw call ≤ 160, 112.776 tam giác ≤ 150.000; ' +
        'lần đo 2026-12-23 (build aabe6853075f) cũng đạt 59,88 fps / 109 draw call.',
      consequence: 'không có — giả định đúng; risk-002 đã đóng 2026-12-24.',
      decisionNeeded: 'không.',
      evidence: [
        'reports/pc-002-mid-range-android-2026-12-25.json',
        'reports/pc-002-mid-range-android-2026-12-23-run4.json',
        'scripts/check-perf-snapshots.mjs',
      ],
    },
    {
      id: 'a-003',
      claim: 'người chơi chấp nhận chờ tối đa 105 giây trước khi bot tiếp quản',
      status: 'insufficient_data',
      verdict:
        'Cơ chế đạt: 45 s mất heartbeat + 60 s giữ ghế = 105 s do test-e2e-008 (tests/roomTimers.test.mjs, chạy CI) kiểm. ' +
        'Chưa có phản hồi của người chơi thật nên chưa kết luận được về sự chấp nhận.',
      consequence: 'nếu sai: giảm 45 hoặc 60 giây (ảnh hưởng 31, ADR-0022).',
      decisionNeeded: 'chưa — chờ dữ liệu; không đổi ngưỡng 45/60 giây.',
      evidence: ['tests/roomTimers.test.mjs'],
      dataNeeded:
        'phản hồi người chơi thật (playtest) hoặc số lần reconnect thành công trong cửa sổ giữ ghế từ slo_samples production.',
    },
    {
      id: 'a-004',
      claim: 'một người vận hành đủ xử lý hàng đợi báo cáo',
      status: 'insufficient_data',
      verdict:
        'Đã có phép đo: scripts/monitor-slo.mjs truy vấn reports_open và cảnh báo p2-reports > 50 (config/slo-alerts.json), ' +
        'vượt ngưỡng thì tắt chat theo ADR-0030. Chưa có số liệu vận hành thật: bảng production 0 dòng tại lần export 2026-12-21.',
      consequence: 'nếu sai: tắt chat (ADR-0030); risk-009.',
      decisionNeeded: 'chưa — chờ dữ liệu; không đổi ngưỡng 50.',
      evidence: ['scripts/monitor-slo.mjs', 'config/slo-alerts.json'],
      dataNeeded: 'chuỗi reports_open theo thời gian từ D1 production khi có người chơi thật.',
    },
    {
      id: 'a-005',
      claim: '30 ngày replay là đủ để giải quyết tranh chấp',
      status: 'insufficient_data',
      verdict:
        'Đã có retention 30 ngày cho match_events (cron dọn hàng ngày trong wrangler.toml) và replay participant-gated. ' +
        'Chưa có tranh chấp thực tế nào được ghi nhận nên chưa kiểm chứng được.',
      consequence: 'nếu sai: tăng hạn lưu và tính lại chi phí D1.',
      decisionNeeded: 'chưa — chờ dữ liệu; không đổi hạn 30 ngày.',
      evidence: ['wrangler.toml', 'docs/33-data-persistence.md'],
      dataNeeded: 'số tranh chấp thực tế sau v1.1 và tuổi ván của các tranh chấp đó.',
    },
  ];
}

export async function buildReport() {
  const limits = loadLimits();
  const measurement = await measureRoomCost();
  const budget = computeBudget(limits, measurement);
  return {
    schemaVersion: 1,
    taskId: 'DIA-141',
    recordedOn: limits.checkedOn,
    commit: commitSha(),
    harness: 'scripts/measure-room-cost.mjs',
    config: 'config/free-plan-limits.json',
    method:
      'RoomDurableObject thật (4 ghế người, 2 xúc xắc) chạy trong Node với storage đếm get/put/delete/setAlarm; ' +
      'mỗi khung client ghi 1 put (room_state_v2) + 1 setAlarm. Ngân sách dùng hạn mức chính thức của Cloudflare ' +
      '(config/free-plan-limits.json) và tải tham chiếu của docs/32 (100 phòng, ~40 khung/phòng/phút).',
    measurement,
    budget,
    assumptions: buildAssumptions(budget),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outIndex = process.argv.indexOf('--out');
  const outPath = path.resolve(root, outIndex === -1 ? 'reports/room-cost-2026-12-26.json' : process.argv[outIndex + 1]);
  const report = await buildReport();
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`wrote ${path.relative(root, outPath)}`);
  console.log(JSON.stringify(report.budget.freePlanAt100Rooms, null, 1));
}
