# ADR-0043 · rate limit tạo/tham gia phòng bằng durable object "shard" theo actor

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-22 | diaryofagianna | — |

## bối cảnh

`40` đặt ra ba giới hạn theo **actor** (guest id hoặc ip): tạo phòng 5 lần/10 phút, 20 lần/ngày; tham gia phòng 20 lần/10 phút. `32` lại ghi bộ đếm `rate` nằm trong durable object **theo phòng**, và `req-be-009` cấm dùng kv để tra cứu. Hai điều đó đi cùng nhau thành một lỗ hổng: mỗi mã phòng là một do riêng, nên kẻ lạm dụng chọn mã phòng mới mỗi lần thì mỗi lần có bucket mới và **không bao giờ** chạm `create_10m`, `create_day` hay `join_10m`. Giới hạn chỉ còn tác dụng trong phạm vi một phòng — đúng lúc không cần.

Thêm một lỗi cùng chỗ: `RoomDurableObject.fetch` sinh khoá ip bằng `ip_${connectionId.slice(0, 8)}`, tức khoá đổi theo **từng kết nối** chứ không theo ip. Kể cả khi bộ đếm nằm đúng chỗ, nhánh "không có guest id" vẫn không bao giờ chạm ngưỡng.

## quyết định

Thêm một durable object thứ hai, `RateLimitShardDurableObject`, đánh địa chỉ theo **actor** chứ không theo mã phòng:

- `idFromName(actorKey)` cho **cả hai** khoá: băm `cf-connecting-ip` (24 hex, ổn định, không lưu ip thô — `req-sec-007`, `40` §dữ liệu cá nhân) và `guestId` khi hello có khai. Một trong hai bucket chạm ngưỡng là từ chối: `guestId` do client tự khai nên nếu chỉ dựa vào nó thì xoay chuỗi mỗi lần là né được `create_10m`/`create_day`/`join_10m`.
- Shard kiểm `create_10m` + `create_day` cho `intent = create`, `join_10m` cho `intent = join`, trả `{ allowed, retryAfterSeconds, rule }`. Từ chối trước khi phòng kịp tạo/ghi bất cứ thứ gì, đúng hợp đồng `rate_limited` + `retryAfter` của `30`.
- Bộ đếm dùng lại `RateLimiter` của `security.ts`, ghi snapshot vào storage của shard sau **mỗi** lần kiểm (kể cả lần bị từ chối, để strike/cooldown không mất khi evict); trước khi ghi gọi `limiter.prune(nowMs)` để bucket quá cửa sổ 24 giờ không sống mãi (`req-sec-007`), và snapshot rỗng thì xoá khoá storage thay vì giữ bản ghi rỗng.
- Việc kiểm nằm ở adapter `RoomDurableObject.webSocketMessage`, trước `blockConcurrencyWhile`; `RoomCore` giữ nguyên hàm thuần và bộ đếm theo phòng cho chat/reaction/snapshot/reconnect.
- Handshake `hello` có `resumeToken` **không** đi qua shard: resume đã có `reconnect_1m` trong phòng, và một kết nối lại hợp lệ không được tính là "tạo phòng mới".
- Thiếu binding `RATE_SHARD` (bản deploy cũ) hoặc shard lỗi → **fail open**, ghi log đã redact. Bộ đếm theo phòng vẫn chặn trong phòng; ưu tiên vận hành thắng một sự cố kiểm soát lạm dụng.
- Hạ tầng: binding `RATE_SHARD` + migration `v2` (`new_sqlite_classes = ["RateLimitShardDurableObject"]`) trong `wrangler.toml`.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| shard do theo actor (chọn) | đúng ngữ nghĩa "theo người", bền qua evict, không cần dịch vụ ngoài, test được bằng node + worker local | thêm một lớp do và một migration; mỗi actor hoạt động là một do nhỏ |
| rate limiting binding của Cloudflare ở tầng Worker | không cần do, chặn sớm trước khi vào phòng | là binding `unsafe`, chưa test được trong `node:test`, không phân biệt được `create`/`join` vì intent chỉ có sau khi mở websocket, và không ghi được strike/cooldown dài hạn |
| một do "bộ đếm toàn cục" duy nhất | ít do nhất | mọi lệnh tạo/join cả hệ thống dồn qua một do → điểm nghẽn và single point of failure |
| giữ nguyên, chỉ ghi chú hạn chế | không đổi gì | `req-sec-005` không đạt ở quy mô nhiều phòng; kẻ lạm dụng tạo phòng vô hạn |
| dùng kv làm bộ đếm | đơn giản | `req-be-009` và `40` cấm kv cho rate limit; kv không nhất quán |

## hệ quả

- `req-sec-005` giờ đúng trên toàn hệ thống: 6 lần tạo phòng từ cùng actor, kể cả 6 mã phòng khác nhau, lần thứ 6 bị `rate_limited`.
- Khoá ip đổi từ "theo kết nối" sang băm của `cf-connecting-ip`; đây là thay đổi hành vi có chủ đích, không phải đổi hợp đồng v2 (client không thấy).
- Deploy phải kèm migration `v2`. Rollback worker không gỡ do đã tạo; do shard cũ để lại vô hại (chỉ là bộ đếm), có thể xoá thủ công nếu muốn.
- Test: `test-sec-015` (shard + snapshot + khoá ip băm + prune bucket 24 giờ) và `test-e2e-020` (6 mã phòng khác nhau cùng guest id, xoay guest id từ cùng ip vẫn bị chặn, cùng guest id qua ip mới vẫn bị bucket guest chặn, resume được miễn, actor khác ip khác không bị ảnh hưởng).
- Chi phí: mỗi actor có hoạt động tạo/join giữ một do nhỏ với một khoá storage; bộ đếm tự cũ đi và bị `prune` theo cửa sổ 24 giờ khi ghi.
- `docs/32` thêm mục "rate-limit shard durable object"; `docs/40` sửa câu "bộ đếm lưu trong do theo phòng" thành hai tầng: shard theo actor cho create/join, theo phòng cho phần còn lại.

- **2026-12-24 (mở rộng phạm vi):** shard cũng nhận `lookup` (60/phút cho `GET /api/rooms/:code`) và `auth_start` (10/10 phút + 30/ngày cho `GET /api/auth/start`, khoá băm `cf-connecting-ip`, kiểm trước khi ghi `auth_pending` vào D1). Không đổi binding hay migration; `test-sec-028`, `test-sec-031`.

- **2026-12-24 (nới lỏng dev-only, DIA-181):** thêm cờ `E2E_RATE_LIMIT_RELAXED` nhân trần luật shard ×`E2E_RATE_LIMIT_MULTIPLIER` (10) **chỉ khi** `ALLOW_LOCALHOST_ORIGINS` cũng bật; `checkGlobalRateLimit` suy ra cờ từ env và chuyển `relaxed` cho shard, `RateLimiter.check` nhận `limitOverride` tuỳ chọn (không đổi cửa sổ). Mục đích: bộ online E2E tạo tới ~9 phòng/IP mỗi lượt (test-e2e-021 retry) vượt trần `create_10m`=5. Production không bật `ALLOW_LOCALHOST_ORIGINS` nên relaxation luôn vô hiệu; `test-sec-037` kiểm truth table + trần production giữ nguyên. Không đổi binding/migration.

liên kết: 30 §lỗi; 32 §rate-limit shard; 40 §rate limit; 41 §deploy; req-sec-005; req-sec-007; req-be-009; test-sec-015; test-e2e-020.
