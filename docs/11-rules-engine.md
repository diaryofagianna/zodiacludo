# 11 · rules engine

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 03, 10 | adr-0002 | 2026-12-21 |

> mục đích: mô tả engine thuần, xác định, dùng chung cho client, bot và server.
> ngoài phạm vi: luật chơi (xem 10), message mạng (xem 30), fixtures và simulation (xem 50).
>
> **phạm vi triển khai hiện tại (biến thể cục bộ):** repo này chỉ chạy biến thể cục bộ tại `src/game/rules.ts` và `src/game/bot.ts`. kiến trúc online đầy đủ trong tài liệu này (durable object, csprng phía server, commit–reveal `sha256`, các lệnh `take_control`/`leave`/`timeout`, các event `seatstatechanged`/`hostchanged` và schema `MatchState`) áp dụng cho backend v1.1 ngoài phạm vi scaffold cục bộ. bản cục bộ vẫn giữ thuần/xác định: bên gọi cung cấp `matchId` và `seed`, `apply(state, cmd) → { state, events }`, `rng` dùng `pcg32` + rejection sampling, `replayGame` phát lại từ command log, và `assertInvariants` kiểm `inv-01..inv-14` (gồm `inv-10..inv-12` khi truyền `context`).

yêu cầu miền `req-eng-*` phát biểu ở cuối tài liệu này; 01 trích `req-eng-006` cho replay.

## mục tiêu

| thuộc tính | cam kết |
| --- | --- |
| **pure** | `apply(state, cmd) → { state, events }`; không i/o, không `Date.now()`, không `Math.random()` |
| **deterministic** | cùng `(state, cmd)` cho cùng `(state', events)` trên mọi runtime |
| **isomorphic** | chạy ở durable object, browser (preview/highlight) và node (test/cli) |
| **một bộ luật** | người chơi, bot và server dùng chung `generateMoves` |
| **serializable** | state là json thuần, không class instance, không `Map`/`Set` |
| **bounded** | `apply` < 1 ms p99 |
| **auditable** | mọi thay đổi state đều có event tương ứng |

không nằm trong engine: mạng, thời gian thực, lưu trữ, xác thực, matchmaking, chat.

## cấu trúc repo

trạng thái v1.0 (đang chạy): repo đơn, chưa có `apps/web/` hay `packages/rules/`. engine thuần nằm ở `src/game/rules.ts`, bot ở `src/game/bot.ts`, hình học bàn ở `src/game/boardGeometry.ts`, fixtures ở `tests/fixtures/`, client react/vite ở `src/`. `npm run build` và `npm test` chạy trực tiếp trên cây này; không có bước chuyển sang monorepo trước khi phát hành v1.0.

```
src/
├── game/          # rules.ts, bot.ts, boardGeometry.ts, characters.ts, ...
├── scene/         # three.js, zodiac/builders, zodiac/shared.ts
├── mascots/       # 12 module dựng hình thủ tục
├── components/    # react
└── shared.ts      # hợp đồng ZodiacSculptFn
tests/             # engine, fixtures, browser, sim, sim.test.mjs
```

cấu trúc monorepo dưới đây là mục tiêu v1.1, khi tách gói engine dùng chung và dựng worker; **không** phải cây đang chạy ở v1.0:

```
packages/
├── rules/                  # engine thuần (package @zodiac/rules)
│   ├── src/
│   │   ├── board.ts        # 52 ô, start/gate, ánh xạ global
│   │   ├── pieces.ts       # pieceLocation, di chuyển, bắt quân
│   │   ├── dice.ts         # roll session, sum/split, maximal
│   │   ├── home.ts         # nước đích, gán target, khoá
│   │   ├── turn.ts         # lượt, bonus, timeout
│   │   ├── seat.ts         # seat state, controller epoch
│   │   ├── ranking.ts      # nhóm a/b, progress points, matchended
│   │   ├── bot.ts          # casual, smart
│   │   ├── apply.ts        # reducer
│   │   └── invariants.ts
│   └── fixtures/
├── protocol/               # schema message/event dùng chung client-server
├── sim/                    # mô phỏng hàng loạt
apps/
└── web/                    # react + vite (github pages)
workers/
└── room/                   # cloudflare worker + durable object
```

khi dựng monorepo v1.1: `rules` **must not** import từ `protocol`, `web`, `workers`; `web` và `workers` **must** dùng cùng version `rules`, kiểm tra qua `rulesVersion` trong state và trong `matchstarted`.

## domain model

```
type Seat = 0 | 1 | 2 | 3;
type Die = 1 | 2;
type DiceMode = 1 | 2;
type TargetStep = 6 | 5 | 4 | 3;

type PieceLocation =
  | { zone: "yard" }
  | { zone: "track"; o: number }        // 0..51
  | { zone: "home"; s: number }         // 1..6
  | { zone: "completed"; s: number };   // s === target

interface PieceState {
  id: number;                 // seat * 4 + k
  seat: Seat;
  loc: PieceLocation;
  target: TargetStep | null;  // null cho tới lần đầu vào đường đích
  entryOrder: number | null;  // 1..4, thứ tự vào đường đích
}

interface SeatState {
  seat: Seat;
  seatType: "human" | "native-bot";
  controller: "human" | "bot";
  humanStatus?: "connected" | "disconnected" | "forfeited";
  botReason?: "configured" | "timeout" | "disconnect" | "forfeited";
  controllerEpoch: number;
  disconnectEpoch: number;
  seatHoldDeadlineAt: number | null;
  timeoutStreak: number;
  joinedAt: number;
  userId: string | null;      // null với native-bot
  displayName: string;
  mascot: string;             // 12 con giáp, chỉ hiển thị
  ready: boolean;
}

interface RollSession {
  rollId: string;
  d1: number;
  d2: number;
  used: { d1: boolean; d2: boolean };
  mode: "sum" | "split" | null;
  moves: Move[];
  reachedGate: number[];      // pieceId tới cửa trong phiên này
}

interface TurnState {
  seat: Seat;
  phase: "awaiting_roll" | "awaiting_move";
  rollsThisTurn: number;      // 1..3
  bonusRollsUsed: number;     // 0..2
  session: RollSession | null;
  deadlineAt: number | null;
}

interface MatchState {
  matchId: string;
  rulesVersion: string;
  phase: "active" | "finished";
  diceMode: DiceMode;
  seats: SeatState[];
  pieces: PieceState[];
  turn: TurnState;
  turnCount: number;          // số lượt gốc đã hoàn tất
  rng: { seed: string; draws: number };
  seq: number;
  startedAt: number;
  finishedAt: number | null;
  result: MatchEnded | null;
}
```

state **must not** chứa class instance, `Map`, `Set` hay tham chiếu vòng. `mascot` chỉ để hiển thị, không vào bất kỳ phép tính luật nào.

## state machine

```
stateDiagram-v2
    [*] --> awaiting_roll
    awaiting_roll --> awaiting_move: roll còn nước hợp lệ
    awaiting_roll --> next_turn: roll không còn nước hợp lệ
    awaiting_move --> next_turn: hết phiên và hết bonus
    awaiting_move --> awaiting_roll: hết phiên và còn bonus
    awaiting_roll --> next_turn: timeout và hết lượt
    awaiting_move --> next_turn: timeout và hết lượt
    next_turn --> awaiting_roll: còn ghế
    next_turn --> [*]: ván kết thúc
```

`next_turn` là bước nội bộ nguyên tử: tăng `turnCount`, chuyển ghế, reset `rollsThisTurn`, đặt `deadlineAt`. nó không phải trạng thái được persist hay gửi ra ngoài.

máy trạng thái của **ván** nằm ở đây; máy trạng thái của **phòng** nằm ở 31. hai máy khác nhau, không trộn.

## commands

engine nhận command đã được room xác thực danh tính và quyền.

| id | type | payload | precondition |
| --- | --- | --- | --- |
| cmd-start | `start` | `{ seed, firstSeat, diceMode }` | chưa active |
| cmd-roll | `roll` | `{ controllerEpoch }` | `awaiting_roll`, đúng ghế, `controller = human` |
| cmd-move | `move` | `{ rollId, controllerEpoch, pieceId, die }` | `awaiting_move`, đúng phiên |
| cmd-takecontrol | `take_control` | `{ controllerEpoch }` | `controller = bot`, `humanStatus != forfeited` |
| cmd-leave | `leave` | `{}` | ghế chưa forfeited |
| cmd-timeout | `timeout` | `{ expectedSeq }` | `now >= deadlineAt` |

- `die ∈ {1, 2, "sum"}`; với một xúc xắc, `die = 1`.
- `timeout` mang `expectedSeq` để chống đua với command thật: nếu `seq` đã thay đổi, command bị bỏ qua im lặng (idempotent).
- không command nào chứa giá trị xúc xắc.
- mọi command mang `controllerEpoch` **must** khớp epoch hiện tại của ghế; lệch → `stale_controller_epoch`, state không đổi.

tên lỗi ở đây là lỗi miền; 30 ánh xạ sang mã lỗi giao thức và giữ nguyên nghĩa.

## events

event là **fact đã xảy ra**, bất biến, có `seq` tăng đơn điệu.

```
interface DomainEvent<T = unknown> {
  seq: number;
  type: EventType;
  at: number;
  v: number;        // schema version
  payload: T;
}
```

| id | type | payload chính |
| --- | --- | --- |
| evt-matchstarted | `matchstarted` | `{ firstSeat, seats, diceMode, rulesVersion }` |
| evt-turnstarted | `turnstarted` | `{ seat, deadline, turnCount }` |
| evt-rolled | `rolled` | `{ seat, rollId, dice: [d1, d2], rollIndex, bonusGranted }` |
| evt-moved | `moved` | `{ seat, rollId, pieceId, from, to, captured, capturedPieceId, diceUsed, remainingDice }` |
| evt-turnended | `turnended` | `{ seat, nextSeat, reason }` |
| evt-seatstatechanged | `seatstatechanged` | khối ở 31 |
| evt-hostchanged | `hostchanged` | `{ seat }` |
| evt-matchended | `matchended` | khối ở 10 |

quy tắc:

- mỗi command được chấp nhận sinh **≥ 1** event; command bị từ chối sinh **0** event và ném `EngineError`.
- `seq` tăng 1 cho **mỗi event**; `state.seq` = seq của event cuối.
- `matchended` xuất hiện đúng một lần, là event cuối của ván.
- quyết định của bot (timeout, disconnect) cũng sinh event như hành động của người chơi.
- bắt quân **không** có event riêng: nó là `moved` với `captured = true` và `capturedPieceId`. event **must not** chứa dữ liệu chỉ để hiển thị (âm thanh, hoạt ảnh).

## sinh nước đi

```
function generateMoves(state, seat, die: number, session): Move[];
```

| loại | điều kiện | kết quả |
| --- | --- | --- |
| deploy | có quân trong chuồng; die = 1 hoặc 6 (1 xúc xắc) / điều kiện 2 xúc xắc | `{ kind: "deploy", pieceId, to: { zone: "track", o: 0 } }` |
| track | `loc.zone = track`, `o + die ≤ 51` | `{ kind: "track", to: { o: o + die } }` |
| home enter | `loc.zone = track`, `o = 51`, `die ≤ target` (hoặc target kế tiếp) | `{ kind: "home-enter", to: { s: die } }` |
| home move | `loc.zone = home`, `s + die ≤ target` | `{ kind: "home-move", to: { s: s + die } }` |

điều kiện hợp lệ của từng loại lấy nguyên từ 10; ở đây chỉ là ánh xạ sang đối tượng `Move`. mọi move **must** kiểm tra:

- đường đi trống (track: `o+1 .. o'-1`; home: `s+1 .. s'-1`);
- đích không có quân cùng phe;
- với home-enter: `pieceId` không nằm trong `session.reachedGate`;
- với track: `o' ≤ 51`.

thứ tự trả về **must** xác định: sắp theo `pieceId` tăng dần, rồi theo `die`.

## phiên tung và ràng buộc cực đại

```
function enumerateSplit(state, session, diceLeft: Die[]): Move[][] {
  if (diceLeft.length === 0) return [[]];
  const out: Move[][] = [];
  for (const die of diceLeft) {
    for (const move of generateMoves(state, session.seat, die, session)) {
      const nextState = applyMove(state, move);
      const nextSession = updateSession(session, move, die);
      for (const tail of enumerateSplit(nextState, nextSession, diceLeft.filter(d => d !== die))) {
        out.push([move, ...tail]);
      }
    }
  }
  return out;
}
```

- `maxLen = max(length)` trên toàn bộ chuỗi.
- nước đi đầu tiên hợp lệ **khi và chỉ khi** nó là phần tử đầu của ít nhất một chuỗi có `length = maxLen`.
- nếu nhiều chuỗi cùng độ dài, người chơi chọn.
- nếu `maxLen = 1`, mọi nước hợp lệ được chấp nhận; phiên kết thúc sau nước đó.
- độ phức tạp: ≤ 4 quân × 2 viên, độ sâu 2 → ≤ 64 lá.

dùng tổng: sinh move với `die = d1 + d2`, tối đa một nước; nếu tồn tại, người chơi **may** chọn `sum` hoặc `split`; `sum` tiêu thụ cả hai viên và kết thúc phiên.

kết thúc phiên: server tính lại `remainingDice` sau mỗi nước; còn viên dùng được → `awaiting_move`; không còn → kết thúc phiên, có bonus → `awaiting_roll`, ngược lại → `next_turn`.

## đường đích

```
function nextTarget(state, seat): TargetStep | null {
  const used = state.pieces.filter(p => p.seat === seat && p.target !== null).length;
  return ([6, 5, 4, 3] as const)[used] ?? null;
}
```

- gán `target` và `entryOrder` tại lần vào đích **thành công** đầu tiên.
- nếu `die > nextTarget` → nước không hợp lệ, target không bị tiêu thụ.
- trong đường đích: `s' = s + die`; `s' < target` dừng tạm; `s' = target` hoàn tất và khoá; `s' > target` không hợp lệ.
- bất biến thứ tự: nếu `entryOrder(a) < entryOrder(b)` và cả hai đang trong đường đích thì `s_a > s_b`.

## rng và seed

thuật toán và nơi sinh seed theo [adr-0002](adr/ADR-0002-state-format-and-rng.md).

- prng: **pcg32** (xsh-rr), state 64-bit lưu dạng hex string; `state.rng.draws` tăng 1 mỗi lần rút.
- seed: 16 byte từ csprng của server, băm cùng `matchId` để tránh trùng; `start` nhận seed từ ngoài, engine chỉ dùng.
- mỗi lần đổ rút một `uint32` với **rejection sampling** để không lệch modulo:

```
limit = 2^32 - (2^32 mod 6)          // 4294967292
do { x = nextUint32() } while (x >= limit)
roll = 1 + (x mod 6)
```

- chế độ hai xúc xắc rút hai giá trị liên tiếp trong cùng một phiên tung; `rolled` ghi `rollIndex` để replay chính xác.
- commit–reveal: server công bố `seedCommitment = sha256(seed)` trước khi ván bắt đầu và `seedReveal` khi kết thúc; client kiểm `sha256(reveal) == commitment` rồi replay. cam kết chỉ có hiệu lực nếu client lưu commitment khi nhận `matchstarted`.
- client **must not** gửi giá trị xúc xắc.

tính công bằng: xác suất mỗi mặt là `1/6` ± sai số thống kê cho phép (chi-square, `α = 0.01`, trên ≥ 10⁶ lần đổ trong simulation ở 50). không cơ chế nào thay đổi xác suất theo người chơi, thời gian hay lịch sử thắng thua.

## bất biến

`assertInvariants(state)` **must** chạy ở dev/test và khi khôi phục snapshot.

| id | bất biến | phạm vi kiểm trong `assertInvariants` cục bộ |
| --- | --- | --- |
| inv-01 | mỗi ghế có đúng 4 quân, `pieces.length = 16` | luôn kiểm theo từng ghế và tổng |
| inv-02 | mỗi ô track tối đa 1 quân | luôn kiểm |
| inv-03 | mỗi nấc home tối đa 1 quân của ghế sở hữu | luôn kiểm |
| inv-04 | `STABLE`: `progress = 0`; `TRACK`: `o ∈ [0, 51]`; `FINISH`: `s ∈ [1, 6]` | luôn kiểm |
| inv-05 | `STABLE`/`TRACK`: `target = null`, `entryOrder = null`; `FINISH`: có `target`, `s ≤ target`, `completed` ⇔ `s = target` | luôn kiểm |
| inv-06 | trong một ghế, các `target` đã gán là duy nhất và theo thứ tự 6, 5, 4, 3 | luôn kiểm |
| inv-07 | không vượt nhau trong đường đích (theo `entryOrder`) | luôn kiểm |
| inv-08 | ghế đang đi chưa `forfeited` | bản cục bộ chưa có `forfeited` — kiểm `control !== 'off'` |
| inv-09 | `rollsThisTurn ∈ [1, 3]` khi đang trong phiên tung/lượt thưởng (`0` khi đầu lượt mới hoặc `ENDED`), `bonusRollsUsed ∈ [0, 2]` | luôn kiểm |
| inv-10 | `seq` tăng đúng bằng số event | kiểm khi truyền `context.events` |
| inv-11 | `controllerEpoch` không giảm | luôn kiểm `>= 0`; kiểm không giảm khi truyền `context.prevControllerEpochs` (bản cục bộ luôn bằng `0`) |
| inv-12 | `matchended` xuất hiện tối đa một lần | luôn kiểm nhất quán `phase === 'ENDED'` với `endReason`/`winner`/`ranking`; kiểm duy nhất & cuối chuỗi khi truyền `context.events` |
| inv-13 | `turnCount ≤ TURN_CAP` (2000) | luôn kiểm |
| inv-14 | `d1, d2 ∈ [1, 6]` (`lastDice` và `roll.dice`) | luôn kiểm |

## xếp hạng

công thức và thứ tự xếp hạng ở 10. engine chỉ cung cấp hàm dựng kết quả:

```
function rankSeats(state): MatchEnded["seats"] {
  const group = (s) => s.seatType === "native-bot" ? "excluded"
    : s.humanStatus === "forfeited" ? "b" : "a";
  // sort: nhóm a trước b; completedPieces desc; progressPoints desc
  // đồng hạng nếu cả hai tiêu chí bằng
}
```

mảng trả về **must** được sắp theo đúng thứ tự xếp hạng: nhóm `a` → `b` → `excluded`, rồi `completedPieces` giảm dần, `progressPoints` giảm dần, `seat` tăng dần. `rank` và `tiedRank` cùng biểu diễn thứ hạng cạnh tranh (ví dụ `1, 2, 2, 4`, nên hai trường bằng nhau theo thiết kế); `native-bot` (`excluded`) có `rank = tiedRank = null`.

> ghi chú phạm vi cục bộ: `rankSeats(state, forfeitedSeats?)` đã hỗ trợ tách nhóm `b` khi truyền tập ghế bỏ cuộc `forfeitedSeats` (dùng cho kiểm thử và backend online v1.1); luồng lệnh bỏ cuộc và luân chuyển `controllerEpoch` vẫn thuộc phạm vi backend online v1.1.

## bot

bot là hàm thuần trên cùng danh sách move: `generateMoves` của engine, không có bộ luật riêng. heuristic `casual` và `smart`, độ trễ và ngưỡng kiểm chứng ở 12.

## serialization và phiên bản

| phiên bản state | thay đổi | migration |
| --- | --- | --- |
| 1 | bản đầu | — |

- state và event là json thuần; `rulesVersion` ghi trong state và trong `matchstarted`; `web` và `workers` từ chối chạy khác version.
- hash để so sánh state = sha-256 của canonical json (key sắp xếp, không khoảng trắng).
- từ chối state có `version` lạ thay vì đoán.

## event log và replay

```
matchLog = {
  matchId, seed, diceMode, seats[],
  commands: [{ seq, seat, type, payload }]
}
```

replay = chạy `apply` từ state khởi tạo với cùng seed và danh sách command; kết quả **must** cho cùng `stateHash` và cùng `matchended`. ván bot và ván tại chỗ không lưu log (01 §9); chỉ ván online mới có replay.

đồng hồ lượt và auto-move **must not** nằm trong engine: engine nhận command, 31 quyết định hết giờ, 12 chọn nước đi thay.

## hiệu năng

| thao tác | ngân sách |
| --- | --- |
| `apply()` | < 0.2 ms p99 (cam kết ngoài: < 1 ms) |
| `generateMoves()` | < 0.1 ms p99 |
| `enumerateSplit()` | < 0.5 ms p99 (≤ 64 lá) |
| `assertInvariants()` | < 0.1 ms (chỉ dev/test) |
| kích thước state json | < 8 kb (4 ghế) |
| kích thước event trung bình | < 300 b |

## yêu cầu

cột **test** theo quy ước của `docs/50`: `test-<tầng>-NNN` là id đã có test thật, `dự kiến: <tầng>-NNN` là chưa có. `npm run check:trace:audit` chặn CI khi một id được nêu mà `tests/` không có.

| id | yêu cầu | test |
| --- | --- | --- |
| req-eng-001 | `apply` là pure, không i/o, không đọc thời gian hệ thống | test-unit-030 |
| req-eng-002 | state json round-trip không mất dữ liệu | test-unit-031 |
| req-eng-003 | một `generateMoves` dùng cho người, bot, server | dự kiến: unit-032 |
| req-eng-004 | `seq` tăng đúng bằng số event | test-prop-006 |
| req-eng-005 | bất biến inv-01..inv-14 giữ sau mọi command | test-unit-082; test-unit-084 |
| req-eng-006 | replay từ event log cho cùng state hash | test-prop-008; test-unit-088 |
| req-eng-007 | bot `casual` đúng thứ tự ưu tiên | test-unit-033 |
| req-eng-008 | bot `smart` đúng bảng điểm | test-unit-034 |
| req-eng-009 | bot delay 600–900 ms, tắt được | test-unit-035 |
| req-eng-010 | `progressPoints` đúng công thức | test-unit-036 |

`prop-005` vẫn dự kiến; `req-rule-022` ở 10 (không có trạng thái treo lượt) hiện do `test-unit-082` giữ ở tầng unit; `req-eng-004`, `req-eng-005` và `req-eng-006` đã có test thật (`test-prop-006`, `test-unit-082`/`test-unit-084`, `test-prop-008`).

### phần bản cũ không dùng

bản cũ của tài liệu này mô tả một engine khác. những điểm đã bị thay thế:

| bản cũ | bản hiện tại | lý do |
| --- | --- | --- |
| 6 ghế, `boardConfig` preset 4p/6p | 4 ghế cố định | 01 §4: 2–4 người |
| `progress 0..57` | `o`, `s`, `target` | 10: vị trí vòng ngoài và nấc đích là hai toạ độ khác nhau |
| ô an toàn, blockade 2 quân | không ô an toàn, mỗi ô 1 quân | 10 §2.1 và `req-rule-019` |
| `mode` có hai giá trị casual và ranked | không có chế độ; chỉ có điều kiện tính điểm | 01 §6.3 và adr-0008 |
| `zodiac` gán theo seed | người chơi tự chọn, chỉ hiển thị | 01 §5.2 |
| `lobby`/`countdown` trong engine | vòng đời phòng ở 31 | 11 không giữ trạng thái phòng |
| event `match_started`, `dice_rolled` | `matchstarted`, `rolled` | quy ước chữ thường ở 00 |
| `rollsThisTurn ≤ 5`, bonus từ capture/finish | tối đa 3 lần tung, bonus khi ra 6 (một xúc xắc) hoặc bộ đôi, cặp 1–6 (hai xúc xắc) | 10 mục bonus |
| `req-eng-002..012` (bản cũ) | `req-eng-001..010` | đánh số lại; các ý còn giá trị đã nằm trong `req-rule-*` và `inv-*` |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | điền domain model, máy trạng thái lượt, ba command, sáu event, nguồn xúc xắc từ `matchseed`, định dạng event log | openhands |
| 2026-12-20 | viết lại theo bản engine mới: bảy thuộc tính, cấu trúc `packages/rules`, 6 command, 8 event, `enumerateSplit`, 14 bất biến, pcg32 + commit–reveal, ngân sách hiệu năng, 10 yêu cầu | openhands |
| 2026-12-20 | ghi bảng các điểm của bản cũ bị thay thế; bỏ event `captured` (gộp vào `moved`) | openhands |
| 2026-12-21 | bảng bản cũ ghi lại điều kiện lượt thưởng theo adr-0040: ra 6 ở một xúc xắc, bộ đôi hoặc cặp 1–6 ở hai xúc xắc | diaryofagianna |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-25 | câu phân bổ id prop sửa cho khớp hiện trạng: `prop-005` vẫn dự kiến còn `req-rule-022` đang do `test-unit-082` giữ ở tầng unit | diaryofagianna |
| 2026-12-28 | DIA-187: repoint các ô `dự kiến:` đã có test thật — `req-eng-001` → `test-unit-030`, `req-eng-002` → `test-unit-031`, `req-eng-004` → `test-prop-006`, `req-eng-005` → `test-unit-082`/`test-unit-084`, `req-eng-006` → `test-prop-008`/`test-unit-088`, `req-eng-008` → `test-unit-034`, `req-eng-010` → `test-unit-036`; bỏ `prop-007` khỏi danh mục | diaryofagianna |
