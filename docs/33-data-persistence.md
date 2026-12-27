# 33 · data & persistence

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.2 | 11, 30, 32 | adr-0005 | 2026-12-23 |

> mục đích: định nghĩa dữ liệu được lưu lâu dài, lưu ở đâu và giữ bao lâu.
> ngoài phạm vi: state tạm của phòng đang chơi (xem 32), bảo mật dữ liệu (xem 40).

## mô hình dữ liệu

| bảng | mục đích | khóa chính | release |
| --- | --- | --- | --- |
| `matches` | một dòng mỗi ván, gồm lý do kết thúc và hạn replay | `id` | v1.1 |
| `match_players` | kết quả từng ghế: số quân hoàn tất, điểm tiến độ, hạng | `(match_id, seat)` | v1.1 |
| `match_events` | event log đã xác thực để replay | `(match_id, seq)` | v1.1 |
| `accounts` | tài khoản liên kết, thay cho guest id | `id` | v1.2 |
| `leaderboard` | điểm cộng dồn theo tài khoản | `account_id` | v1.2 |
| `pair_history` | số ván tính điểm mỗi cặp trong tuần, chống cày điểm | `(season_week, account_a, account_b)` | v1.2 |
| `reports` | báo cáo tin nhắn và hành vi | `id` | v1.2 |
| `auth_sessions` | họ refresh token xoay vòng và phát hiện dùng lại | `id` (`token_hash` unique) | v1.2 |
| `auth_pending` | state tạm của OAuth/PKCE (`state`, `code_verifier`, `nonce`, guest id dạng băm); hết hạn 10 phút | `state` | v1.2 |
| `auth_exchange_codes` | mã đổi phiên dùng một lần (chỉ lưu hash) và trạng thái liên kết guest | `code_hash` | v1.2 |
| `auth_ws_tickets` | ticket WebSocket dùng một lần (chỉ lưu hash) | `ticket_hash` | v1.2 |
| `guest_account_links` | liên kết guest id (dạng băm) với tài khoản | `guest_id_hash` | v1.2 |
| `signing_keys` | siêu dữ liệu khoá ký ES256 xoay 90 ngày theo `kid` | `kid` | v1.2 |
| `slo_samples` | tổng hợp SLI 5 phút/phòng cho `req-ops-004` (command, độ trễ p95, reconnect) | `(bucket_start, room_code)` | v1.2.1 |

d1 là read model (32): không bảng nào ở đây nằm trên đường tới hạn của command. state đang chơi nằm trong durable object.

## schema d1

```
create table matches (
  id                text primary key,          -- matchId
  room_code         text not null,
  dice_mode         integer not null,
  rules_version     text not null,
  started_at        integer not null,
  ended_at          integer,
  reason            text,                      -- human_finished | turn_cap | remaining_human_wins | no_human_remaining
  human_winner_seat integer,
  ranking_eligible  integer not null default 0,
  replay_expires_at integer                    -- ended_at + 30 ngày
);
create index idx_matches_ended on matches(ended_at);

create table match_players (
  match_id        text not null,
  seat            integer not null,
  account_id      text,
  seat_type       text not null,               -- human | native-bot
  controller      text not null,               -- human | bot
  human_status    text,                        -- connected | disconnected | forfeited
  completed       integer not null,            -- số quân hoàn tất
  progress_points integer not null,
  rank            integer,                     -- null với native-bot
  tied_rank       integer,
  points_earned          integer,                     -- điểm xếp hạng của ván này
  participant_token_hash text,                        -- sha256 resume token của ghế (migration 0002)
  primary key (match_id, seat)
);
create index idx_mp_account on match_players(account_id);

create table match_events (
  match_id text not null,
  seq      integer not null,
  type     text not null,
  at       integer not null,
  v        integer not null,
  actor    text not null,
  payload  text not null,
  primary key (match_id, seq)
);

create table accounts (
  id           text primary key,               -- opaque (`acc_…`), không chứa thông tin người dùng
  provider     text not null,                  -- google | apple
  provider_sub text not null,                  -- mã người dùng phía provider; làm ẩn danh khi xoá tài khoản
  display_name text not null,
  mascot       text not null,                  -- một trong 12 mascot id ở 03
  created_at          integer not null,
  deleted_at          integer,
  delete_requested_at integer                   -- migration 0002; xoá cứng dữ liệu cá nhân trong 30 ngày
);
create unique index idx_accounts_provider on accounts(provider, provider_sub);

create table auth_sessions (
  id           text primary key,
  account_id   text not null,
  family_id    text not null,
  token_hash   text not null unique,            -- sha256 của refresh token opaque 256-bit
  created_at   integer not null,
  expires_at   integer not null,                -- created_at + 30 ngày
  rotated_at   integer,                         -- được đổi lấy token mới
  revoked_at   integer,                         -- bị thu hồi khi xoay hoặc phát hiện dùng lại
  replaced_by  text,                            -- id của session kế tiếp
  last_seen_at integer
);
create index idx_auth_sessions_family on auth_sessions(family_id);
create index idx_auth_sessions_account on auth_sessions(account_id);
create index idx_auth_sessions_expires on auth_sessions(expires_at);

-- migration 0003: state tạm cho OAuth/PKCE, mã đổi phiên và ticket WS dùng một lần
create table auth_pending (
  state         text primary key,
  provider      text not null,
  code_verifier text not null,
  nonce         text not null,
  guest_id_hash text,
  redirect_uri  text not null,
  created_at    integer not null,
  expires_at    integer not null                 -- created_at + 10 phút
);
create index idx_auth_pending_expires on auth_pending(expires_at);

create table auth_exchange_codes (
  code_hash         text primary key,            -- sha256 của mã đổi phiên một lần
  account_id        text not null,
  guest_id_hash     text,
  created_at        integer not null,
  expires_at        integer not null,            -- created_at + 60 giây
  used_at           integer,
  guest_link_status text                         -- migration 0004: none | linked | conflict
);
create index idx_auth_exchange_expires on auth_exchange_codes(expires_at);

create table auth_ws_tickets (
  ticket_hash   text primary key,                -- sha256 của ticket WebSocket một lần
  account_id    text not null,
  created_at    integer not null,
  expires_at    integer not null,                -- created_at + 60 giây
  used_at       integer
);
create index idx_auth_ws_tickets_expires on auth_ws_tickets(expires_at);

create table guest_account_links (
  guest_id_hash text primary key,               -- sha256 của guest id (uuid v4) trên thiết bị
  account_id    text not null,
  linked_at     integer not null,
  unlinked_at   integer
);
create index idx_gal_account on guest_account_links(account_id);

create table signing_keys (
  kid         text primary key,
  status      text not null default 'active',   -- active | retiring | retired
  public_jwk  text not null,                    -- chỉ phần công khai; khoá riêng ở secrets store
  created_at  integer not null,
  rotate_at   integer not null,                 -- created_at + 90 ngày
  retired_at  integer
);
create index idx_signing_keys_status on signing_keys(status);

create table leaderboard (
  account_id text primary key,
  points     integer not null,
  games      integer not null,                 -- số ván đủ điều kiện
  wins       integer not null,
  updated_at integer not null
);
create index idx_lb_points on leaderboard(points desc);

create table pair_history (
  season_week text not null,                   -- tuần iso, ví dụ 2026-W51
  account_a   text not null,                   -- luôn là chuỗi nhỏ hơn
  account_b   text not null,
  rated_games integer not null,
  primary key (season_week, account_a, account_b)
);

create table reports (
  id           text primary key,
  reporter_id  text,
  target_id    text,
  match_id     text,
  message_seq  integer,
  message_text text,                           -- bản sao tin bị báo cáo
  category     text not null,
  status       text not null default 'open',
  created_at   integer not null,
  resolved_at  integer
);
create index idx_reports_status on reports(status, created_at);

create table slo_samples (
  bucket_start        integer not null,          -- mốc bắt đầu bucket 5 phút (unix ms)
  room_code           text not null,
  commands_total      integer not null default 0,
  commands_success    integer not null default 0,
  latency_hist_json   text not null,             -- số khung tích luỹ <= [50,100,200,300,500,800,1200,2000,5000] ms
  reconnect_attempts  integer not null default 0,
  reconnect_success   integer not null default 0,
  reconnect_failures  integer not null default 0,
  primary key (bucket_start, room_code)
);
create index idx_slo_samples_bucket on slo_samples(bucket_start);
```

- không có cột `rating` hay `rating_delta`: điểm theo thứ hạng, không elo ([adr-0008](adr/ADR-0008-leaderboard-scoring.md)).
- `match_players.participant_token_hash` và `auth_sessions`/`guest_account_links`/`signing_keys` thêm bởi migration `0002` (additive, cột cũ vẫn NULL); không lưu refresh token hay resume token thô.
- migration `0003` thêm `auth_pending`, `auth_exchange_codes`, `auth_ws_tickets` (chỉ lưu hash của mã/ticket); migration `0004` thêm `auth_exchange_codes.guest_link_status` (`none` | `linked` | `conflict`) để phân biệt không có guest id với guest id đã gắn tài khoản khác; migration `0005` thêm `slo_samples` và `idx_slo_samples_bucket` cho SLI của `req-ops-004` (ghi gộp mỗi 5 phút trong Room DO, không ghi D1 trên đường nóng của command).
- `pair_history` luôn lưu cặp theo thứ tự chuỗi để một cặp chỉ có một dòng mỗi tuần.

## migration

- tên file: `NNNN-mm-dd-mo-ta.sql`, ví dụ `0001-12-20-matches.sql`.
- chỉ thêm bảng, thêm cột, thêm index; không đổi tên hay xoá cột trong cùng một migration.
- mỗi migration chạy một lần, ghi lại trong bảng `migrations` do wrangler quản lý.
- quay lui: viết migration mới đảo ngược thay vì sửa migration đã chạy.
- trước khi chạy trên production, chạy trên d1 local với một bản sao dữ liệu thật đã ẩn danh.
- migration **must** chạy được khi hệ thống đang phục vụ: không khoá bảng lâu hơn 5 giây.

## retention

| dữ liệu | giữ bao lâu | xóa thế nào |
| --- | --- | --- |
| `match_events` (replay) | 30 ngày kể từ `ended_at` | cron xoá theo `replay_expires_at` |
| `matches`, `match_players` | 2 năm | cron xoá theo `ended_at` |
| `reports` | 90 ngày sau khi đóng | cron xoá theo `resolved_at` |
| `pair_history` | 8 tuần | cron xoá tuần cũ hơn 8 tuần |
| log kỹ thuật của worker | 7 ngày | retention của cloudflare |
| ip băm / guest id dùng cho rate limit | 24 giờ | bucket trong DO `RATE_SHARD` bị prune khi ghi nếu quá 24 giờ; không ghi vào d1 |
| `auth_sessions` | 30 ngày kể từ lúc cấp (`expires_at`) | cron xoá sau `expires_at`; đăng xuất/xoá tài khoản thu hồi ngay |
| `auth_pending` | 10 phút | cron xoá theo `expires_at` |
| `auth_exchange_codes`, `auth_ws_tickets` | TTL 60 giây | cron xoá bản hết hạn (theo `expires_at`) và bản đã dùng cũ hơn 90 ngày (`used_at`) |
| `accounts` đã yêu cầu xoá | xoá mềm + làm ẩn danh ngay, xoá cứng trong 30 ngày | cron `purgeDeletedAccounts` xoá `accounts` cùng `auth_sessions`/`guest_account_links`/`auth_ws_tickets`/`auth_exchange_codes`; `leaderboard` và kết quả ván giữ dạng ẩn danh theo `account_id` |
| `guest_account_links` | đến khi xoá tài khoản (bị xoá ngay); cron chỉ dọn bản ghi có `unlinked_at` quá 90 ngày (hiện chưa có luồng gỡ liên kết nên `unlinked_at` luôn `NULL`) | xoá ngay khi xoá tài khoản; cron chỉ khớp khi `unlinked_at` được set |
| `signing_keys` | khoá cũ chuyển `retiring` sau 90 ngày, giữ 20 phút để xác minh token cũ rồi tự chuyển `retired`; cron xoá khoá `retired` quá 90 ngày | chỉ public JWK nằm ở D1, khoá riêng ở secrets store; `verifyAccessToken` từ chối mọi khoá đã quá grace dù trạng thái lưu là gì |
| `slo_samples` | 8 ngày (cửa sổ reconnect 7 ngày + 1 ngày đệm) | cron xoá theo `bucket_start` |
| nội dung chat | không lưu | chỉ lưu bản sao tin bị báo cáo, trong `reports` |

## archive và replay

- nguồn: bảng `events` trong durable object (32), chép sang `match_events` khi `matchended`, batch ≤ 100 dòng mỗi transaction.
- định dạng: một dòng mỗi event, `{ seq, type, at, v, actor, payload }`; danh sách này cộng `seed` và `rulesVersion` là đủ để dựng lại ván (11).
- truy xuất: `GET /api/matches/{matchId}/replay` (30) đọc `match_events`, kiểm `replay_expires_at` và **bắt buộc** xác thực người trong ván qua cookie `zl_resume` (hoặc `Authorization: Bearer <resumeToken>` cho client cũ) so với `match_players.participant_token_hash` (migration `0002`, `adr-0042`, `risk-012`); ván archive trước `0002` có cột `NULL` nên không truy xuất được. Từ v1.2.0 (2026-12-22), cờ `PUBLIC_REPLAY_ENABLED = "true"` đã bật cùng client fetch + dựng `ReplayEvent[]`; cờ chỉ là cổng bật tính năng, không mở quyền cho người ngoài ván.
- replay **must** dựng lại bằng cùng `rulesVersion`; thiếu version → `replay_unavailable`.
- idempotent theo `matchId`: chép lại không tạo dòng trùng.

## tài khoản

| trường | bắt buộc | là dữ liệu cá nhân | ghi chú |
| --- | --- | --- | --- |
| `id` | có | không | opaque `acc_…`, không chứa thông tin người dùng |
| `provider`, `provider_sub` | có | có | định danh bên thứ ba, không hiển thị; khi xoá tài khoản đổi thành `deleted:<id>` |
| `display_name` | có | có | lấy từ claim `name` (hoặc phần trước `@` của email) lúc tạo tài khoản, đã làm sạch; hiển thị trong ván; khi xoá đổi thành `Deleted player` |
| `mascot` | có | không | một trong 12 mascot id ở 03 |
| `created_at` | có | không | thời điểm tạo |
| `deleted_at` | không | không | xoá mềm ngay khi người chơi yêu cầu; dữ liệu cá nhân bị xoá cứng sau 30 ngày |
| `delete_requested_at` | không | không | thời điểm yêu cầu xoá (migration `0002`), mốc cho cron purge sau 30 ngày |

guest id dạng thô **không** nằm trong `accounts`; DO phòng chỉ giữ `resumeHash` của ghế và state phòng (mất khi phòng đóng, tối đa 10 phút sau khi ván kết thúc), DO `RATE_SHARD` có thể dùng guest id thô làm khoá bucket rate limit (prune khi ghi nếu quá 24 giờ); khi liên kết tài khoản thì chỉ hash SHA-256 của guest id nằm trong `guest_account_links`/`auth_pending`/`auth_exchange_codes` (và guest id là `actor` trong `match_events` của ván online, giữ 30 ngày). chi tiết về dữ liệu cá nhân và quyền xoá ở 40.

## bảng xếp hạng

cách tính điểm và thứ tự xếp hạng theo [adr-0008](adr/ADR-0008-leaderboard-scoring.md); tài liệu này chỉ giữ bảng dẫn xuất `account_id`, `points`, `games`, `wins`, `updated_at` (hiển thị tên/con giáp bằng `LEFT JOIN accounts`) và cách cập nhật từ `matchended`.

replay: event log của ván online được chép sang d1 khi ván kết thúc và giữ **30 ngày**; endpoint và định dạng ở 30. bảng `matches` giữ `matchId`, `rulesVersion`, `finishedAt` để replay tìm được log. *v1.1 chỉ lưu và sweep dữ liệu; từ v1.2.0 (2026-12-22), việc truy xuất qua endpoint/UI đã bật theo [adr-0042](adr/ADR-0042-replay-online-deferred-to-v1.2.md): client fetch + dựng `ReplayEvent[]` (`test-e2e-013`), cờ `PUBLIC_REPLAY_ENABLED = "true"`, SLO 24 giờ, và chỉ người trong ván có token hợp lệ mới xem được.*

### cập nhật

- cập nhật khi ván kết thúc và chỉ khi `matches.ranking_eligible = 1`.
- idempotent theo `matchId`: ghi lại không cộng điểm hai lần.
- điểm mỗi ván theo thứ hạng (`1 → 3`, `2 → 2`, `3 → 1`, `4 → 0`); ghế nhóm b luôn 0; `native-bot` không nhận điểm.
- xếp hạng: `points` giảm dần, đồng điểm thì so `wins`, rồi `games`.
- chỉ hiển thị người có `games ≥ 10` (ngưỡng duy nhất, thống nhất với [adr-0008](adr/ADR-0008-leaderboard-scoring.md) và `40`); truy vấn `limit 100` (khớp worker).

### chống cày điểm

| giới hạn | giá trị |
| --- | --- |
| ván tính điểm mỗi cặp trong 7 ngày | 3 |
| số đối thủ khác nhau tối thiểu | 3 |
| số ván đủ điều kiện tối thiểu để hiện trên bảng | 10 |
| lịch sử cặp | `pair_history` theo tuần iso |

ván vượt ngưỡng vẫn được ghi vào `matches` và `match_players` nhưng `ranking_eligible = 0` và không cộng điểm. điều kiện đủ tư cách tính điểm ở 32; hành vi gian lận khác ở 40.

## sao lưu ngoài và khôi phục

- **vị trí hiện tại (2026-12-22): artifact GitHub Actions mã hoá bằng age, giữ 30 ngày** — thay cho nhánh git `backups/d1` (bản plaintext cũ; workflow cũ đã tắt và nhánh đã xoá ngày 2026-12-22). R2 vẫn chưa được bật trên tài khoản Cloudflare nên không dùng R2. Repo công khai nên chỉ upload bản mã hoá; private key age không nằm trên GitHub. RPO mục tiêu 24 giờ, RTO mục tiêu 4 giờ (chưa đo đầu-cuối).
- `.github/workflows/d1-backup.yml` kích hoạt theo cron `30 3 * * *` tức 03:30 UTC hằng ngày (sau sweep retention 03:00 của Worker) và trên `workflow_dispatch`: cài `age` v1.4.0 từ release chính thức (kiểm SHA-256; package `age` của Ubuntu có thể cũ hơn và không đọc được khoá post-quantum `age1pq1...`), export production D1 bằng `npx wrangler d1 export DB --remote -y --output "$RUNNER_TEMP/d1.sql"` với `umask 077` và trap xoá bản plaintext khi step kết thúc, mã hoá bằng `age -r "$RECIPIENT" -o "$RUNNER_TEMP/d1.sql.age"`, rồi upload artifact `d1-backup-<run_id>` với `retention-days: 30`. Artifact tự hết hạn sau 30 ngày; git history không còn giữ bản sao lưu. **Độ lệch schedule đo được ngày 2026-12-26:** cron luôn diễn giải theo UTC, nhưng GitHub tạo run trễ ~7,5 giờ — `created_at` của bốn kỳ schedule liên tiếp 12-23..12-26 là `2026-12-23T10:39:43Z`, `2026-12-24T10:48:24Z`, `2026-12-25T10:56:55Z`, `2026-12-26T10:28:50Z`, tức lệch +7h09m / +7h18m / +7h27m / +6h59m; ba kỳ đầu trễ tăng ~8,5 phút mỗi kỳ nhưng kỳ 12-26 lại sớm hơn nên không có quy luật để ngoại suy; cả bốn có `created_at == run_started_at` nên độ trễ sinh ở tầng scheduler của GitHub, không phải hàng đợi runner và không phải múi giờ. Khoảng giữa hai bản sao lưu đo được `24h08m41s`, `24h08m31s` rồi `23h31m55s` — dao động quanh mốc 24 giờ chứ không dôi hệ thống; nếu scheduler bỏ hẳn một kỳ thì RPO thành 48 giờ mà pipeline vẫn xanh vì run gần nhất luôn `success`. Không đổi cron vì đổi mốc giờ không sửa được độ trễ phía GitHub; số liệu, thực nghiệm đối chứng và rule độ tươi `p2-d1-backup-freshness` (`offsite_backup_age_hours > 30`, `∞` khi chưa từng có run success, thêm ngày 2026-12-26) ghi ở bảng cảnh báo và mục sao lưu của `41`.
- **Credential CI hiện tại:** `.github/workflows/d1-backup.yml` lấy `CLOUDFLARE_API_TOKEN` từ Infisical qua GitHub OIDC, bằng Machine Identity `gh-zodiacludo-d1-backup` (GitHub Environment `backup`, project `zodiacludo-d1-backup`, environment slug `prod`, path `/`, project role **Viewer**). Project backup giữ một Cloudflare token riêng với quyền **D1 Edit / Write** (permission group `e088828ddeb7432b884b3f91749b2666`, resource account `6e156d947f68ebbd8448703ac21d68dc = *`). Worker deployment dùng project và token riêng `zodiacludo-worker-deploy`; không dùng chung token. **Không lưu Cloudflare token trong GitHub Repository Secrets.** GitHub Repository Variables gồm `INFISICAL_BACKUP_IDENTITY_ID`, `INFISICAL_BACKUP_PROJECT_ID`, `INFISICAL_DEPLOY_IDENTITY_ID`, `INFISICAL_DEPLOY_PROJECT_ID`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID` và `D1_BACKUP_AGE_RECIPIENT` (public key age `age1...`; age v1.4.0 thường sinh `age1pq1...`). Các id Cloudflare không ghi vào `wrangler.toml`; step *Render Wrangler config with CI ids* sinh config tạm qua `scripts/render-wrangler-config.mjs` cho lệnh `--remote`. **Không dùng D1 Read** — endpoint `POST /accounts/{account}/d1/database/{id}/export` mà `wrangler d1 export` gọi yêu cầu D1 Write; token D1 Read trả `10000 Authentication error` dù vẫn đọc được dữ liệu bằng `d1 execute`. Thiếu secret Infisical hoặc variable thì step `Check configuration` fail đỏ. API token được tạo trong Cloudflare (My Profile → API Tokens → Create Custom Token → Account policy → D1 → **Edit**) rồi lưu vào project backup tương ứng trong Infisical, không phải GitHub. Với thao tác `wrangler` thủ công, đăng nhập bằng `wrangler login` hoặc dùng token ngắn hạn trong shell cục bộ; không tái sử dụng token production của CI. Private key tạo bằng `age-keygen -o d1-backup.key` (age v1.4.0 trở lên), cất ngoài repo (đã có trong `.gitignore`); mất key thì không giải mã được bản sao lưu.
- Khôi phục ngoài time travel: vào Actions → run **D1 off-site backup** còn hạn (artifact giữ 30 ngày) → tải artifact `d1-backup-<run_id>` → giải nén được `d1.sql.age` → `age -d -i d1-backup.key -o d1.sql d1.sql.age` → `wrangler d1 execute DB --remote --file=d1.sql`; xoá `d1.sql` ngay sau khi kiểm tra. Thao tác này **ghi đè** dữ liệu hiện tại; ưu tiên `wrangler d1 time-travel restore` trước, vì đã diễn tập 3,1 s ở `41`. Artifact cũ hơn 30 ngày không còn để khôi phục.
- **Diễn tập restore tự động (2026-12-24, DIA-136): `npm run rehearse:restore`** (`scripts/rehearse-restore.mjs`). Diễn tập **không bao giờ ghi đè production**: script tạo D1 scratch mới trên cùng tài khoản, nạp dump đã giải mã vào scratch, đối chiếu schema/số dòng với production **chỉ đọc** (SELECT), đo RTO đầu-cuối rồi xoá scratch và nghiền (ghi đè random 3 lượt + unlink) bản plaintext trong `finally`. Lệnh restore thật trong runbook ở trên (ghi đè production) chỉ dùng khi sự cố thật, không dùng cho diễn tập. Hai chế độ: `--target remote` (diễn tập prod thật, cần `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, xác thực Cloudflare ngắn hạn và private key được cấp) và `--target local` (tự kiểm chứng đường ống với D1 local, không cần credential — **không tính là diễn tập prod**). `--check-only` kiểm header age v1/sha256/kích thước artifact mà không cần key. Báo cáo JSON ghi `reports/restore-rehearsal.json` (hoặc `--report`). Lưu ý kỹ thuật đã kiểm chứng: D1 chặn `PRAGMA integrity_check` qua API (`SQLITE_AUTH`) nên script kiểm integrity vật lý trên SQLite đã restore (file local read-only, hoặc export scratch rồi nạp in-memory — bản round-trip cũng bị nghiền ngay sau kiểm); D1 cũng giới hạn số nhánh compound SELECT nên đếm dòng theo lô 5 bảng. age phải ≥ 1.4.0 (khoá post-quantum `mlkem768x25519`).
- Lịch sử kiểm chứng: bản export plaintext `2026-12-21.sql` (8 bảng, khớp dump seed, không có dữ liệu người dùng) từng được đẩy lên `backups/d1` bởi run `50891400165` theo workflow cũ và đã kiểm chứng replay được vào sqlite trống. Workflow mã hoá age đã chạy thử thành công 2026-12-22 (`workflow_dispatch` run `51035695923` trên commit `dc69590`): artifact `d1-backup-51035695923` được tải về, giải mã bằng `age -d` và nạp vào SQLite in-memory — 15 bảng (gồm `d1_migrations`, `sqlite_sequence`), `PRAGMA integrity_check` = `ok`; artifact hết hạn 2027-01-21 10:36 UTC, bản plaintext tạm đã xoá.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | trỏ cách tính điểm bảng xếp hạng về adr-0008 | openhands |
| 2026-12-20 | thêm mốc retention 30 ngày cho replay theo 30 | openhands |
| 2026-12-20 | điền bảy bảng d1, quy tắc migration, retention, archive và replay, tài khoản, cập nhật và chống cày điểm bảng xếp hạng | openhands |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-21 | chốt nơi lưu bản sao ngoài là nhánh git `backups/d1`; thêm workflow export hằng ngày 03:30 UTC và hướng dẫn khôi phục | diaryofagianna |
| 2026-12-22 | thêm repo secret `CLOUDFLARE_API_TOKEN` (D1 Edit); chạy thử workflow export thành công, file SQL lên `backups/d1` | diaryofagianna |
| 2026-12-22 | migration `0002` (auth_sessions, guest_account_links, signing_keys, `match_players.participant_token_hash`, `accounts.delete_requested_at`); thống nhất ngưỡng 10 ván và `LIMIT 100` theo adr-0008 | diaryofagianna |
| 2026-12-22 | chuyển bản sao ngoài D1 từ nhánh git `backups/d1` sang artifact GitHub Actions mã hoá age v1.4.0, giữ 30 ngày; thêm biến `D1_BACKUP_AGE_RECIPIENT`, khoá riêng ngoài GitHub | diaryofagianna |
| 2026-12-22 | chạy thử workflow mã hoá age thành công (run `51035695923`, commit `dc69590`): tải artifact, giải mã được, 15 bảng, `integrity_check` = `ok`; xoá bản plaintext tạm | diaryofagianna |
| 2026-12-22 | cập nhật schema/retention cho migration `0003` (`auth_pending`, `auth_exchange_codes`, `auth_ws_tickets`) và `0004` (`guest_link_status`); ghi nhận replay v1.2 đã bật participant-gated, nhánh `backups/d1` đã xoá | diaryofagianna |
| 2026-12-22 | làm rõ retention theo code: bucket `RATE_SHARD` dùng IP băm/guest id thô và prune 24 giờ khi ghi; `guest_account_links.unlinked_at` và `signing_keys.retired` chưa được set trong code nên cron tương ứng chưa có dòng khớp | diaryofagianna |
| 2026-12-23 | bỏ `account_id` và `database_id` khỏi `wrangler.toml`; CI lấy từ repo variable `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_D1_DATABASE_ID` và sinh config tạm bằng `scripts/render-wrangler-config.mjs` cho lệnh `--remote` | diaryofagianna |
| 2026-12-23 | ghi nhận token Cloudflare dùng chung có thêm quyền Workers Scripts Edit cho job `deploy-worker` (trạng thái lịch sử trước cutover Infisical) | diaryofagianna |
| 2026-12-24 | CI chuyển sang hai Cloudflare token riêng trong Infisical; D1 backup dùng Machine Identity `gh-zodiacludo-d1-backup` qua OIDC; GitHub chỉ giữ identity/project IDs và resource IDs trong Variables | diaryofagianna |
| 2026-12-23 | `signing_keys`: `retiring` tự chuyển `retired` sau grace 20 phút; `verifyAccessToken` từ chối khoá quá hạn dù trạng thái lưu | diaryofagianna |
| 2026-12-23 | resume token phòng online chuyển sang cookie HttpOnly `zl_resume` (risk-016); replay xác thực bằng cookie hoặc Bearer cũ | diaryofagianna |
| 2026-12-24 | DIA-136: thêm `scripts/rehearse-restore.mjs` (`npm run rehearse:restore`) — diễn tập restore vào D1 scratch không đụng production, đo RTO đầu-cuối, nghiền plaintext; tự kiểm chứng đường ống chế độ local với dump tổng hợp + khoá age dùng một lần (`reports/restore-rehearsal-selftest.json`, pass, 14 bảng, integrity ok); artifact mới run `51552254594` đã tải + kiểm header `mlkem768x25519`/sha256 (`--check-only`); deploy-worker thật pass ở CI #153, backup OIDC pass ở run #7 | diaryofagianna |
| 2026-12-25 | DIA-129: migration `0005` thêm `slo_samples` (14 bảng nghiệp vụ, 16 bảng kể cả `d1_migrations`/`sqlite_sequence`) lưu bucket SLI 5 phút/phòng do `workers/room/sloMetrics.ts` gộp trong Room DO; retention 8 ngày, cron xoá theo `bucket_start`; không ghi D1 trên đường nóng của command | diaryofagianna |
| 2026-12-26 | ghi chú độ lệch schedule của bản sao lưu D1 ngoài: cron `30 3 * * *` nhưng GitHub tạo run trễ +7h09/+7h18/+7h27 ở ba kỳ 12-23..12-25 với `created_at == run_started_at` (trễ ở tầng scheduler, không phải runner hay múi giờ); khoảng hai bản liên tiếp 24h08m nên RPO 24 giờ dôi ~9 phút, một kỳ bị bỏ sẽ thành RPO 48 giờ mà vẫn xanh; chi tiết và việc mở ghi ở `41` | diaryofagianna |
| 2026-12-27 | chốt kỳ schedule 12-26 của `d1-backup.yml` và sửa bullet độ lệch đã lỗi so với `41`: run `51934770501` lúc `10:28:50Z` (lệch +6h58m50s, `created_at == run_started_at`, `success` sau 35 giây) nên độ lệch không tăng đơn điệu và khoảng hai bản liên tiếp là `23h31m55s` — RPO 24 giờ dao động quanh mốc chứ không dôi hệ thống; việc mở "kiểm tra độ tươi" đã đóng từ `f437b1b` bằng rule thứ bảy `p2-d1-backup-freshness` (`offsite_backup_age_hours > 30`, `∞` khi chưa từng có run success) mô tả ở `41` | diaryofagianna |
