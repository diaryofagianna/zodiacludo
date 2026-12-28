# 32 · backend architecture

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.1 | 11, 30, 31 | adr-0004 | 2026-12-22 |

> mục đích: mô tả worker, durable object, alarm, hibernation, giới hạn và chi phí của backend.
> ngoài phạm vi: schema D1 và retention (xem 33), message (xem 30), vòng đời phòng (xem 31).

yêu cầu miền `req-be-*` phát biểu ở cuối tài liệu này.

## ràng buộc

| ràng buộc | hệ quả |
| --- | --- |
| frontend tĩnh trên github pages | không có server node; multiplayer phải chạy trên cloudflare |
| 100 phòng đồng thời trên gói miễn phí | do duration và storage phải tiết kiệm; bật hibernation |
| mỗi ván là một đơn vị nhất quán mạnh | single-writer: một durable object cho mỗi ván |
| mã phòng tra cứu tức thời | `idFromName(roomCode)`, **không** dùng kv |
| replay 30 ngày | event log chép sang d1 khi ván kết thúc |
| không lưu ip lâu dài | ip băm / guest id chỉ dùng rate limit, bucket bị prune 24 h khi ghi |

## topology

```
flowchart TB
    subgraph static["github pages"]
      s["react + three.js (static)"]
    end
    subgraph edge["cloudflare"]
      w["worker: api + ws upgrade"]
      r["worker: replay api"]
    end
    subgraph state["stateful"]
      do["room do (1 per roomCode)"]
    end
    subgraph data["storage"]
      d1[("d1: accounts, matches, events, leaderboard, reports")]
      q[["queue (tuỳ chọn)"]]
    end
    s -->|https| w
    s -->|wss| w
    w -->|idFromName(roomCode)| do
    do -->|outbox khi kết thúc| q
    q --> d1
    do -->|replay copy| d1
    s -->|get replay| r
    r --> d1
```

nguyên tắc:

1. **room do là nguồn sự thật** của ván đang diễn ra.
2. **d1 chỉ là read model** cho hồ sơ, lịch sử, xếp hạng, replay.
3. **github pages không giữ bí mật** và không chạy websocket server.
4. worker stateless; mọi state đi qua do hoặc d1.

## room durable object

### trách nhiệm

| việc | mô tả |
| --- | --- |
| xác thực kết nối | kiểm tra origin, resume token, `rulesVersion` |
| tạo và tham gia phòng | `intent = create/join`, cấp ghế, cấp resume token |
| nhận command | parse, rate limit, kiểm tra `controllerEpoch` và `rollId` |
| áp dụng luật | gọi `apply()` của `@zodiac/rules` |
| persist | ghi event và snapshot atomically trước khi broadcast |
| phát sóng | gửi event cho mọi kết nối; đẩy thêm `snapshot` cuối mỗi batch event làm đổi ván hoặc lobby (adr-0044) |
| đồng hồ | deadline lượt, phát hiện mất kết nối, giữ chỗ, đóng phòng |
| bot | tự chơi khi timeout, mất kết nối hoặc rời trận |
| kết thúc | phát `matchended`, chép event log sang d1 |

### vòng đời

```
create ──▶ lobby ──▶ active ──▶ finished ──▶ retention ──▶ delete
             │          │
             └─ close ──┘ (mọi người rời phòng chờ)
```

- `retention`: giữ phòng sau khi kết thúc để client lấy kết quả và replay, mặc định **10 phút**.
- xoá do bằng `deleteAll()` sau retention.

### lưu trữ (sqlite-backed do)

```sql
create table meta (
  key   text primary key,
  value text not null
); -- roomCode, matchId, phase, seq, rulesVersion, createdAt

create table events (
  seq    integer primary key,
  type   text not null,
  at     integer not null,
  v      integer not null,
  actor  text not null,          -- userId, guestId hoặc bot:<seat>
  reason text,                   -- timeout | disconnect | forfeited, với quyết định của bot
  data   text not null
);

create table state (
  id         integer primary key check (id = 1),
  seq        integer not null,
  json       text not null,
  updated_at integer not null
);

create table seats (
  seat            integer primary key,
  user_id         text,
  guest_id        text,
  resume_hash     text not null,   -- sha-256 của token, không lưu token thô
  seat_type       text not null,
  last_contact_at integer,         -- cho alarm 45 giây
  created_at      integer not null
);

create table dedupe (
  cmd_id     text primary key,     -- cmdId từ 30
  response   text not null,
  created_at integer not null
);

create table rate (
  bucket     text not null,
  window_at  integer not null,
  count      integer not null,
  primary key (bucket, window_at)
);
```

- `state.json` là snapshot mới nhất, ghi sau **mỗi nước đi** và mỗi chuyển trạng thái quan trọng.
- bản `state` đó cũng được đẩy cho client dưới dạng message `snapshot` ở cuối mỗi batch event làm đổi `gameState` hoặc trạng thái lobby (`ready`, `updatesettings`, join/leave phòng chờ) qua `pushGameSnapshot` (adr-0044); client không tự dựng state từ event.
- `events` là log đầy đủ để replay và khôi phục; `actor` và `reason` cần cho kiểm toán quyết định của bot.
- `resume_hash` thay vì token thô: lộ storage không lộ token.
- `dedupe` giữ 256 command gần nhất để gửi lại không áp dụng hai lần (`req-proto-013`).
- lịch sử chat tối đa 50 tin (`MAX_CHAT_HISTORY`) lưu trong khoá `room_chat_v1` riêng, chỉ ghi delta nhỏ (`chat`, `seq`, `dedupe`, tối đa 50 `chat` event) cho message `chat` thay vì ghi lại toàn bộ `room_state_v2`; mỗi lần commit trạng thái đầy đủ sẽ ghi đè rồi xoá khoá delta (`test-e2e-035`, DIA-163). Không lưu nội dung chat lâu dài; chỉ lưu bản sao tin bị báo cáo trong d1.

### khôi phục

```
1. đọc state (id = 1)
2. đọc events where seq > state.seq order by seq
3. apply từng event (hoặc nạp thẳng state nếu không có event mới)
4. assertInvariants
5. nạp seats, meta
```

nếu bất biến thất bại: log khẩn, đánh dấu phòng `corrupt`, từ chối command, phát `internal_error` (xem risk-007 ở 61).

### ghi bền trước khi trả lời

```
cmd ─▶ validate ─▶ apply() ─▶ begin
                              insert events (n)
                              update state (seq, json)
                              update meta (phase, seq)
                              insert dedupe
                            commit ─▶ broadcast ─▶ phản hồi (nếu có)
```

- **must not** broadcast trước commit.
- commit lỗi → `internal_error`; state ram bị bỏ, nạp lại từ storage.
- `apply` và persist bọc trong `blockConcurrencyWhile` để command khác không chen giữa.

### alarm

một alarm tại một thời điểm, đặt bằng `min` của:

| hạn | khi nào |
| --- | --- |
| `lastContactAt + 45s` | ghế `connected` |
| `seatHoldDeadlineAt` | ghế `disconnected` |
| `turn.deadlineAt` | phase `active` |
| `retentionUntil` | phase `finished` |

alarm handler **must** idempotent: kiểm tra `expectedSeq` và `controllerEpoch` trước khi áp dụng timeout hoặc chuyển bot.

Mỗi batch xử lý xong **must** đặt lại alarm (`setAlarm`), kể cả batch không ghi đè (`ping`, `requestsnapshot`): durable object chỉ có **một** ô alarm, nên nếu bỏ bước này object ngủ theo alarm cũ và hạn `turn.deadlineAt` / `lastContactAt + 45s` / `seatHoldDeadlineAt` không còn ai đánh thức (`test-e2e-028`). Batch có ghi (`mutated`) được phép đặt alarm tại `now` vì ghế bot chơi ngay; batch chỉ đọc chỉ đặt khi hạn lớn hơn `now`, để chuỗi heartbeat không biến object thành vòng lặp nóng.

### hibernation

- bật websocket hibernation api.
- state nặng nằm trong storage; ram chỉ giữ khi đang xử lý.
- `websocketMessage` tự nạp state nếu chưa có.
- mục tiêu: do duration < 20% thời lượng phòng thực tế.

### bot controller

- bot chạy trong do, dùng `@zodiac/rules` và `bot.ts`.
- quyết định của bot ghi event với `actor = "bot:<seat>"`, `reason = timeout | disconnect | forfeited`.
- một alarm chạy trọn lượt bot: tung xúc xắc nếu phase `ROLL`, rồi gọi `chooseBotChain` **một lần** cho phase `MOVE` và áp toàn bộ bước còn hợp lệ của chuỗi (dừng khi đổi phase, đổi ghế hoặc chạm `BOT_MAX_STEPS_PER_ALARM = 8`). Chuỗi tách hai bước vì vậy chỉ cần một alarm và một lần ghi `room_state_v2`, không chọn lại giữa chuỗi (`test-e2e-037/038`, DIA-185).
- lỗi giữa chuỗi vẫn ghi backoff 250 ms → 30 s, giữ các event đã phát trước đó và không re-arm alarm tại `now` (`test-e2e-039`, DIA-144).
- độ trễ 600–900 ms mô phỏng bằng alarm nhỏ; trong mô phỏng tắt.
- bot **must** dùng `casual` khi tiếp quản ghế người.

## rate-limit shard durable object

`40` đặt giới hạn theo **actor** (guest id hoặc ip), nhưng bộ đếm trong room do chỉ thấy một mã phòng. Một do thứ hai, `RateLimitShardDurableObject`, giữ phần giới hạn liên phòng ([adr-0043](adr/ADR-0043-global-rate-limit-shard.md)):

```
const ipKey = hashIpForRateLimit(cfConnectingIp);   // ip chỉ dạng băm
const keys = guestId && guestId !== ipKey ? [ipKey, guestId] : [ipKey];
for (const actorKey of keys) {
  const id = env.RATE_SHARD.idFromName(actorKey);
  // một trong hai bucket chạm ngưỡng là từ chối
}
```

| việc | ở đâu | ghi chú |
| --- | --- | --- |
| tạo phòng 5/10 phút, 20/ngày | shard theo actor | kiểm trước khi phòng ghi gì; từ chối → `rate_limited` + `retryAfter` |
| tham gia phòng 20/10 phút | shard theo actor | chặn dò mã phòng bằng nhiều mã khác nhau |
| tra phòng 60/phút, bắt đầu đăng nhập 10/10 phút + 30/ngày | shard theo actor | tra phòng không đánh thức room DO; `/api/auth/start` chặn trước khi ghi `auth_pending` vào D1 |
| chat, reaction, snapshot, reconnect | room do (theo phòng) | như cũ, `rate` trong state phòng |
| resume (`hello` có `resumeToken`) | không qua shard | đã có `reconnect_1m` trong phòng |

- shard ghi snapshot bộ đếm vào storage sau mỗi lần kiểm (kể cả lần bị từ chối) để evict không reset cửa sổ và strike; trước khi ghi gọi `limiter.prune(nowMs)` để bỏ bucket quá 24 giờ (`req-sec-007`), snapshot rỗng thì xoá khoá storage;
- `enforceGlobalRateLimit` kiểm **cả** bucket băm IP lẫn bucket `guestId` (nếu có) và từ chối nếu một trong hai chạm ngưỡng: `guestId` do client tự khai nên không thể là bằng chứng danh tính duy nhất, còn IP băm thì ổn định theo kết nối.
- thiếu binding `RATE_SHARD` hoặc shard lỗi → fail open, log đã redact; bộ đếm theo phòng vẫn còn.
- **must not** dùng kv cho bộ đếm (`req-be-009`).

## định tuyến mã phòng


```
const id = env.room.idFromName(roomCode);   // roomCode đã chuẩn hoá
const stub = env.room.get(id);
```

- `create` trên mã tồn tại → `room_exists`; do không ghi gì.
- `join` trên mã chưa tồn tại → `room_not_found`; do không ghi gì.
- không dùng kv, không dùng d1 để tra mã phòng.
- giới hạn dò mã theo 40.

chi tiết message và chuẩn hoá mã ở 30; thuộc tính mã ở 31.

## d1

vai trò và quy tắc:

- d1 **must not** nằm trên đường tới hạn của command; không đọc ghi d1 khi ván đang chơi.
- ghi d1 chỉ sau khi ván kết thúc (hoặc khi có báo cáo), idempotent theo `matchId`.
- mọi truy vấn có index; bảng xếp hạng giới hạn `limit 100`.
- `match_events` xoá sau 30 ngày, `reports` sau 90 ngày, bằng cron.

schema, migration, retention và cách chép event log sang d1 thuộc 33.

### điều kiện tính điểm

```
function isRankedEligible(m: Match): boolean {
  return m.serverManaged
    && m.humanSeats >= 2
    && m.allHumansLoggedInBeforeStart
    && !m.abandoned                       // không phải mọi ghế human đều forfeited
    && !(m.reason === "turn_cap" && m.winner === null)
    && m.reason !== "forfeited_seat_finished";
}
```

- ván có ghế bot tiếp quản vẫn đủ điều kiện.
- ghế `forfeited` xếp cuối nhưng ván vẫn tính cho người còn lại.
- ván chạm trần có người thắng theo bảng xếp hạng (adr-0041) vẫn đủ điều kiện; chỉ ván chạm trần hoà (`winner === null`) bị loại.
- sáu điều kiện sản phẩm ở 01 §6.3; điểm số theo [adr-0008](adr/ADR-0008-leaderboard-scoring.md); chống cày điểm và bảng điểm ở 33.

## replay

- khi `matchended`, do chép `events` sang `match_events` (batch ≤ 100 dòng mỗi transaction).
- `matches.replay_expires_at = endedAt + 30 ngày`.
- `GET /api/matches/{id}/replay` giới hạn `match_events` ở `REPLAY_EVENT_LIMIT = 5000` dòng (`LIMIT ?` lấy thêm 1 dòng để đặt cờ `truncated` mà không cần thêm truy vấn); replay cần `matchended` nên ván bị cắt giữa chừng sẽ không dựng được thay vì trả response không giới hạn (`test-sec-034`, DIA-161).
- `GET /api/leaderboard` dùng Cache API với `cache-control: public, max-age=30, s-maxage=60, stale-while-revalidate=30` thay cho `no-store`, khoá theo URL + `Origin` (tôn trọng `Vary`), điểm mới thấy trong ≤ 60 giây (`test-sec-035`, DIA-162).
- worker `GET /api/matches/{id}/replay` **luôn** kiểm tra quyền "người trong ván": header `Authorization: Bearer <resumeToken>` được băm và so với `match_players.participant_token_hash` (migration `0002`, `test-sec-016`); cờ `PUBLIC_REPLAY_ENABLED` là cổng bật tính năng, **không** phải công tắc công khai — bật cờ mà không có token hợp lệ vẫn trả `403 replay_forbidden` (`risk-012`, `adr-0042`).
- cron xoá `match_events` hết hạn và `reports` quá 90 ngày.
- replay **must** dựng lại bằng cùng `rulesVersion`; nếu thiếu version, trả `replay_unavailable`.
- *v1.2 theo [adr-0042](adr/ADR-0042-replay-online-deferred-to-v1.2.md):* v1.1 đã chép event vào `match_events` và giữ cờ `false`. Từ v1.2.0 (2026-12-22), cờ `PUBLIC_REPLAY_ENABLED = "true"` đã bật cùng client fetch/dựng `ReplayEvent[]` (`test-e2e-013`), SLO 24 giờ và kiểm quyền "người trong ván" qua `participant_token_hash` (không đưa token vào URL); endpoint vẫn fail-closed kể cả khi cờ bật. Ván archive trước migration `0002` có cột `NULL` nên vẫn không xem lại được.

### tài khoản v1.2

- `/api/auth/*` (worker stateless) thực hiện authorization code + PKCE cho google/apple, đổi code lấy access JWT ES256 15 phút (chỉ trong bộ nhớ) và refresh opaque 30 ngày (cookie `httpOnly`/`secure`/`sameSite=lax` (hoặc `sameSite=none` khi frontend và worker khác site), xoay theo họ + phát hiện dùng lại).
- WebSocket không gửi được `Authorization`: client xin `POST /api/auth/ws-ticket` (ticket dùng một lần, 60 giây) rồi đưa vào `hello.accountTicket`; worker đổi ticket lấy `accountId` và gắn vào ghế trước khi trận bắt đầu — đây là một trong các điều kiện tính điểm.
- Khoá ký xoay 90 ngày, hai khoá song song `active`/`retiring`; phần riêng chỉ ở secrets store, phần công khai ở `signing_keys`.
- `POST /api/auth/delete` ghi `delete_requested_at`, thu hồi session, xoá liên kết guest và làm ẩn danh tên/`provider_sub`; cron xoá cứng sau 30 ngày mà không xoá `leaderboard`/`match_players` (kết quả ván vẫn ẩn danh). Trên prod (2026-12-28), `AUTH_SIGNING_KEYS` đã cấu hình (`signingReady: true`), secret Google nằm trong Infisical `/oidc` và được `deploy-worker` đồng bộ nên `/api/auth/config` trả `providers: ["google"]`; Apple chưa có secret (pending tài khoản Apple Developer) nên chưa xuất hiện.

định dạng và endpoint ở 30; bảng và retention ở 33.

## nhất quán và chế độ lỗi

| tình huống | hành vi |
| --- | --- |
| do bị evict | nạp state và replay event; ws tự reconnect |
| commit lỗi | `internal_error`; client xin snapshot và thử lại |
| broadcast lỗi | event đã bền; client nhận qua snapshot |
| chép d1 lỗi | retry qua alarm hoặc outbox; không ảnh hưởng ván |
| hai kết nối cùng token | kết nối cũ đóng `session_replaced` |
| alarm trễ | xử lý theo `now`; deadline đã qua thì áp dụng ngay |
| mã phòng bị dò | rate limit; do không ghi khi từ chối |
| mất region | ván đang chơi mất kết nối; rto 1 h |

## mở rộng và chi phí

| thành phần | cách mở rộng |
| --- | --- |
| room do | tự nhiên theo số phòng |
| worker | stateless, tự động |
| d1 | đọc replica; ghi batch sau trận |
| replay | d1 cộng cron xoá |

ước lượng 100 phòng đồng thời, 4 người:

| hạng mục | ước tính |
| --- | --- |
| do requests | ~40/phòng/phút |
| do duration | < 20% thời lượng phòng (hibernation) |
| d1 writes | ~10/phòng khi kết thúc |
| d1 storage | ~50 kb/phòng (events) |
| worker requests | ~4/phòng/phút |

con số **must** được xác thực bằng load test trước phát hành.

> đo 2026-12-26 (DIA-141, `reports/room-cost-2026-12-26.json`): bảng trên thiếu khoản **rows written của DO** — mỗi khung client ghi 1 `put` (`room_state_v2`) + 1 `setAlarm` = 2 rows written, nên ở 100 phòng và 40 khung/phòng/phút cần 11,52 triệu rows written/ngày, gấp 115× hạn mức gói miễn phí 100.000/ngày (hết sau 12,5 phút). `room_state_v2` tăng tới ~1,2 MB sau 200 lượt (cửa sổ dedupe 256 cmdId) và mỗi khung ghi lại toàn bộ state. Duration thì đạt (28,4% hạn mức với ngân sách 5 ms/khung, đo ~2,6 ms/khung). Xem `61` a-001 và quyết định chi phí ở `41`.

## ngân sách độ trễ

| chặng | p95 |
| --- | --- |
| client → edge | 80 ms |
| edge → do | 20 ms |
| `apply()` | 1 ms |
| commit | 30 ms |
| broadcast 4 client | 30 ms |
| **tổng** | **≤ 300 ms** |

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-be-001 | một do mỗi phòng qua `idFromName`, xử lý tuần tự | test-e2e-016; dự kiến: e2e-002 |
| req-be-002 | snapshot sau mỗi nước đi, event log đầy đủ | test-e2e-017; dự kiến: unit-041 |
| req-be-003 | event log có `seq`, `actor`, `at`, `v`, payload | dự kiến: unit-042 |
| req-be-004 | replay chép sang d1, giữ 30 ngày | test-e2e-013 |
| req-be-005 | quyết định bot ghi event kèm `reason` | dự kiến: unit-043 |
| req-be-006 | deadline lượt do server đặt | test-e2e-007 |
| req-be-007 | giữ chỗ 45 giây và 60 giây do server | test-e2e-008 |
| req-be-008 | 100 phòng đồng thời | dự kiến: load-005 |
| req-be-009 | không dùng kv hoặc d1 để tra mã phòng | test-sec-028; dự kiến: unit-044 |
| req-be-010 | phòng đóng sau retention, do bị xoá | dự kiến: unit-045 |
| req-be-011 | điều kiện tính điểm đúng | test-unit-046 |
| req-be-012 | chống cày điểm theo cặp và theo tuần | test-unit-047 |

### phần bản cũ không dùng

bản cũ của tài liệu này mô tả một backend lớn hơn nhiều. những điểm đã bị thay thế:

| bản cũ | bản hiện tại | lý do |
| --- | --- | --- |
| 500+ ván đồng thời | 100 phòng đồng thời | gói miễn phí; con số lớn chưa có nhu cầu |
| lobbydo, quick match, `ratingBucket` | không có matchmaking | 01 §4: chỉ phòng riêng tư, không hàng đợi ghép trận |
| elo, mùa giải, cron chốt mùa | điểm theo thứ hạng, không mùa | [adr-0008](adr/ADR-0008-leaderboard-scoring.md) |
| r2 là nguồn sự thật lịch sử, `archiveKey` | d1 giữ `match_events` 30 ngày | giảm một dịch vụ; 30 ngày là đủ cho replay |
| kv cho feature flags và config | không dùng kv | chưa có cờ nào cần bật; thêm khi thật cần |
| ticket JWT | resume token | 30 |
| snapshot mỗi 50 event, ring buffer 256 | snapshot sau mỗi nước đi | state < 8 kb (11), không cần ring buffer |
| `presence` table | `seats.last_contact_at` | alarm 45 giây đã cần cột này |
| p95 ≤ 120 ms | p95 ≤ 300 ms | tính cả mạng tới client, không chỉ edge → do |
| cron rollup leaderboard theo giờ | không có | điểm cập nhật khi ván kết thúc |

`dedupe` của bản cũ **được giữ** để đáp ứng `req-proto-013` (gửi lại cùng `cmdId` không áp dụng hai lần).

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | viết theo bản backend mới: ràng buộc gói miễn phí, topology, room do, sqlite, khôi phục, ghi bền, bốn alarm, hibernation, bot, d1 là read model, replay, chế độ lỗi, chi phí, ngân sách 300 ms, 12 yêu cầu | openhands |
| 2026-12-20 | tách schema d1 sang 33; thêm cột `actor`, `reason`, `last_contact_at` và bảng `dedupe`; ghi bảng phần bản cũ bị thay thế | openhands |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | ghi nhịp phát `snapshot` cuối mỗi batch event trận theo adr-0044 | diaryofagianna |
| 2026-12-22 | sau review: snapshot cả batch event lobby; shard prune 24 giờ và kiểm cả bucket IP + guestId | diaryofagianna |
| 2026-12-22 | replay fail-closed theo `participant_token_hash` (`0002`) ngay cả khi bật cờ;leaderboard `LIMIT 100` khớp `32`/`33`; `test-sec-016/017` | diaryofagianna |
| 2026-12-22 | đồng bộ v1.2.0: replay đã bật cờ cùng client/UI nhưng vẫn participant-gated; ghi nhận trạng thái OIDC prod (`providers: []`, chờ secret) | diaryofagianna |
| 2026-12-22 | làm rõ retention shard rate limit: prune bucket 24 giờ khi ghi, khoá có thể là guest id thô | diaryofagianna |
| 2026-12-23 | alarm: mọi batch phòng còn sống đều `setAlarm` (batch chỉ đọc chỉ đặt khi hạn lớn hơn `now`); `GET /api/rooms/:code` chặn origin trước khi đọc trạng thái và giới hạn theo ip băm (`lookup_1m`) | diaryofagianna |
| 2026-12-24 | P1 bảo mật/tải: mở rộng shard sang `auth_start`, POST `/api/auth/*` đổi phiên bắt buộc JSON, bot lỗi lùi alarm 250 ms→30 s; tách delta chat `room_chat_v1`, giới hạn replay `match_events` 5000 dòng và cache leaderboard 30/60 giây (`test-sec-031/032/034/035`, `test-e2e-033/035`) | diaryofagianna |
| 2026-12-25 | bảng yêu cầu backend: 4 ô hạ xuống `dự kiến:`, 3 ô repoint sang test thật đang claim cùng req (`req-be-001`→`test-e2e-016`, `req-be-002`→`test-e2e-017`, `req-be-009`→`test-sec-028`) và vẫn giữ ô `dự kiến` cho phần chưa phủ; cổng `check:trace:audit` phủ tài liệu này | diaryofagianna |
| 2026-12-26 | DIA-141: thêm ghi chú đo được dưới bảng chi phí room do — bảng bỏ sót khoản rows written của durable object: mỗi khung client ghi 1 `put` (`room_state_v2`) + 1 `setAlarm` = 2 rows written, nên 100 phòng × 40 khung/phút cần 11,52 triệu rows/ngày, gấp 115 lần hạn mức gói miễn phí và hết sau 12,5 phút; duration vẫn đạt (28,4% hạn mức); giả định a-001 và quyết định chi phí dẫn ở `61` và `41` | diaryofagianna |
| 2026-12-26 | DIA-141: `req-be-008` đổi id dự kiến từ `perf-003` sang `load-005` — `perf-003` do `test-perf-003` của SLO nắm, còn tải 100 phòng thuộc tầng `load` (k6, trước release) theo bảng tầng ở `50`; hạn mức gói miễn phí đo được ở `test-perf-004` ghi trong `41` và `61` | diaryofagianna |
| 2026-12-27 | DIA-185: bot trong room do chạy trọn lượt trong một alarm — tung xúc xắc rồi chọn chuỗi một lần bằng `chooseBotChain`, áp các bước còn hợp lệ (tối đa `BOT_MAX_STEPS_PER_ALARM = 8`), dừng khi đổi phase; lỗi giữa chuỗi vẫn backoff (DIA-144) và giữ event đã phát (`test-e2e-037/038/039`) | diaryofagianna |
