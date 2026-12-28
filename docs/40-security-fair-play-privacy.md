# 40 · security, fair play & privacy

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.1 | 01, 30, 32, 33 | adr-0006 | 2026-12-23 |

> mục đích: định nghĩa mối đe doạ, biên giới tin cậy, chống gian lận và dữ liệu cá nhân.
> ngoài phạm vi: pipeline và giám sát (xem 41), cấu trúc backend (xem 32).

yêu cầu miền `req-sec-*` phát biểu ở cuối tài liệu này. rủi ro đánh số `risk-NNN` sống ở 61, tài liệu này chỉ trích.

## mô hình mối đe doạ

### tài sản

| tài sản | mức nhạy cảm | nơi lưu |
| --- | --- | --- |
| tài khoản liên kết (provider sub, tên, con giáp) | trung bình | d1 |
| kết quả trận, điểm xếp hạng | thấp | d1 |
| resume token | cao | client và hash trong do |
| seed xúc xắc | cao trong ván | do, event log |
| báo cáo chat | cao | d1 |
| nội dung chat | trung bình | chỉ bản sao tin bị báo cáo |

### tác nhân

| tác nhân | khả năng | động cơ |
| --- | --- | --- |
| người chơi tò mò | sửa js, xem network | thử giới hạn, thắng |
| kẻ gian lận | script tự động, nhiều tài khoản | leo bảng xếp hạng, phá ván |
| kẻ quấy rối | chat, tên hiển thị | quấy rối |
| bot dò mã phòng | dò 6 ký tự | vào phòng lạ, phá ván |
| kẻ tấn công | ddos, xss, khai thác lỗi | phá dịch vụ, đánh cắp token |

### stride

| mối đe doạ | kịch bản | biện pháp |
| --- | --- | --- |
| **s**poofing | dùng resume token của người khác | token 128-bit, lưu hash, một kết nối mỗi ghế |
| **t**ampering | sửa `move` hoặc giá trị xúc xắc | server-authoritative, `controllerEpoch`, `rollId`, kiểm tra luật |
| **r**epudiation | phủ nhận chat hoặc báo cáo | event log, bảng `reports`, audit |
| **i**nformation disclosure | lộ token hoặc dữ liệu cá nhân qua log, url | không log token; token không trong url công khai (q-009) |
| **d**enial of service | spam command, mở nhiều kết nối | rate limit, giới hạn kết nối mỗi người, cloudflare ddos |
| **e**levation of privilege | guest gọi quyền host hoặc quản trị | kiểm tra host ở do; không có quyền quản trị nào ngoài host ở v1.1 |
| **s**poofing (xúc xắc) | server thiên vị kết quả | seed trong event log, cam kết trước ván, replay kiểm chứng được |

### rủi ro

| id | rủi ro | mức | giảm thiểu |
| --- | --- | --- | --- |
| risk-008 | dò mã phòng để vào phòng lạ | trung bình | 32⁶ mã, rate limit, do không ghi khi từ chối |
| risk-009 | chat độc hại | cao | lọc ba ngôn ngữ, báo cáo, tắt chat khi quá tải |
| risk-010 | lộ secret trong frontend | cao | không có secret ở pages, ci quét `dist/` |
| risk-011 | cày điểm bằng phòng riêng | trung bình | 3 ván mỗi cặp mỗi tuần, 3 đối thủ, 10 ván |
| risk-012 | replay làm lộ tên người chơi | thấp | chỉ người trong ván, giữ 30 ngày; từ v1.2.0 (2026-12-22) cờ `PUBLIC_REPLAY_ENABLED = "true"` cùng client/UI replay, nhưng endpoint vẫn fail-closed: kiểm `Authorization` + `match_players.participant_token_hash`, người ngoài nhận `403 replay_forbidden` (`test-sec-016`, adr-0042); v1.1 từng trả `403` và dời phần client sang v1.2 |

các rủi ro về state hỏng, chi phí, hiệu năng và dữ liệu guest ở 61 (`risk-001`, `risk-006`, `risk-007`).

## biên giới tin cậy

- github pages chỉ phục vụ file tĩnh. **must not** chứa khóa ký, client secret, service token, thư mục `key/`.
- mọi thao tác đặc quyền nằm ở worker hoặc durable object.
- build client chỉ nhận biến công khai (`VITE_API_BASE`, `VITE_WS_BASE`).
- ci **must** quét `dist/` tìm chuỗi giống secret trước khi deploy (`req-sec-001`).

## origin, csp, xss

- websocket và **mọi** route phòng (kể cả tra mã phòng `GET /api/rooms/:code`) **must** kiểm tra `origin` theo allowlist `ALLOWED_ORIGINS`; origin `localhost`/`127.0.0.1` chỉ được chấp nhận khi bật biến `ALLOW_LOCALHOST_ORIGINS` (mặc định **tắt**), vì origin vòng lặp lại do máy người chơi kiểm soát: tin tưởng nó trên prod sẽ cho mọi tiến trình cục bộ đọc phản hồi có cookie và nhận mã đổi quyền (`test-sec-002/026/027`).
- cửa origin nằm ở **Worker**, không chỉ ở room object: `workers/room/security.ts` liệt kê các route đánh thức Durable Object hoặc đọc D1 (`/api/rooms/:code`, `/room/:code`, `/api/matches/:id/replay`, `/api/leaderboard`) và Worker trả `403 origin_not_allowed` ngay khi `origin` có mặt mà không nằm trong allowlist (`isWorkerOriginGatedRoute`). Room DO vẫn giữ nguyên kiểm tra của nó — hai lớp, phòng khi gọi thẳng object hoặc thêm route mới mà quên khai báo. `/health` và `/api/auth/*` **không** nằm trong danh sách: monitor phải xem được Worker khi tính năng online bị tắt, còn `/api/auth/config` là route công khai (`test-sec-030`). Request không có header `origin` (tooling ngoài trình duyệt, `k6`) vẫn đi xuống lớp cũ nên hành vi không đổi.
- csp đặt bằng thẻ meta vì pages không cho custom header:

```
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
media-src 'self';
connect-src 'self' wss://<worker-host> https://<worker-host>;
font-src 'self';
base-uri 'self';
```

- `frame-ancestors` **không** có tác dụng trong thẻ meta; trình duyệt bỏ qua. muốn chặn nhúng iframe phải có header từ worker, hoặc chấp nhận khoảng trống và ghi vào checklist.
- `style-src 'unsafe-inline'` là nhượng bộ cho tailwind và style runtime; `script-src` **must not** có `unsafe-inline` hay `unsafe-eval`.
- react tự escape; **must not** dùng `dangerouslySetInnerHTML` cho nội dung người dùng.
- chat, tên hiển thị, tên phòng chỉ hiện dạng text thuần và làm sạch trước khi lưu hoặc hiển thị.

## giới hạn tốc độ

theo cả ip băm lẫn guest id (một trong hai chạm ngưỡng là chặn; `chat`, `reaction` và `báo cáo chat` đều đi qua `checkActorRate`, không cho xoay guest id để đặt lại bucket ip — `test-sec-039`):

| hành động | giới hạn |
| --- | --- |
| tạo phòng | 5 phòng mỗi 10 phút; 20 phòng mỗi ngày |
| tham gia phòng | 20 lần mỗi 10 phút |
| chat | 5 tin mỗi 10 giây, tối đa 120 ký tự |
| reaction | 10 lần mỗi 10 giây |
| báo cáo chat | 10 lần mỗi phút |
| yêu cầu snapshot | 30 lần mỗi phút |
| kết nối lại | 30 lần mỗi phút |
| tra phòng `GET /api/rooms/:code` | 60 lần mỗi phút theo ip băm |
| bắt đầu đăng nhập `GET /api/auth/start` | 10 lần mỗi 10 phút, 30 lần mỗi ngày theo ip băm |

- vượt → `rate_limited` kèm `retryAfter`.
- tái phạm nhiều lần → tạm chặn ip hoặc guest id 15 phút.
- bộ đếm tạo/tham gia phòng, tra phòng và bắt đầu đăng nhập lưu ở durable object **shard theo actor** (khoá là băm của ip, và bucket guest id khi có; một trong hai chạm ngưỡng là chặn) để giới hạn đúng trên nhiều mã phòng và trước khi `auth_pending` bị ghi vào D1; bucket quá 24 giờ bị prune khi ghi; các bộ đếm còn lại (chat, reaction, snapshot, reconnect) lưu trong durable object theo phòng; **must not** dùng kv ([adr-0043](adr/ADR-0043-global-rate-limit-shard.md)).
- mọi POST `/api/auth/*` làm đổi cookie/phiên (`token`, `logout`, `link-guest`, `ws-ticket`, `delete`) **must** có `Content-Type: application/json` (không cho `text/plain` hay form); đây là header không nằm trong danh sách CORS-safelisted nên buộc trình duyệt preflight — CORS chặn đọc không tự chặn CSRF.
- khoá ip **must** là băm ổn định của `cf-connecting-ip`, không phải giá trị sinh theo kết nối; ip thô không lưu ở đâu.
- **chỉ dev/E2E (DIA-181):** biến `E2E_RATE_LIMIT_RELAXED` nhân trần các luật shard lên 10 lần (giữ nguyên cửa sổ) để bộ online E2E không cạn ngân sách `create_10m` khi `test-e2e-021` thử lại nhiều phòng. Biến này **vô hiệu** nếu thiếu `ALLOW_LOCALHOST_ORIGINS` (vốn mặc định tắt trên production), nên giới hạn production không đổi; chỉ worker E2E cục bộ bật cả hai cờ (`test-sec-037`).

## xác thực và phân quyền

chỉ áp dụng từ v1.2 khi có tài khoản (01 §6.2). v1.1 chơi bằng guest id và resume token.

| thành phần | quy tắc |
| --- | --- |
| guest | tạo ngay khi vào, không mật khẩu; nâng cấp thành tài khoản mà không mất dữ liệu |
| đăng nhập | google hoặc apple oidc, authorization code kèm pkce |
| access token | jwt es256, ttl 15 phút, giữ trong bộ nhớ, **must not** vào `localStorage` |
| refresh token | opaque 256-bit, xoay mỗi lần dùng, 30 ngày, cookie `httpOnly`, `secure`; `sameSite=lax` khi frontend và worker cùng site, `sameSite=none` khi khác site (GitHub Pages ↔ `*.workers.dev`, nếu không trình duyệt bỏ cookie và phiên mất sau 15 phút) |
| phát hiện dùng lại refresh token | thu hồi cả họ token và buộc đăng nhập lại |
| khoá ký | xoay 90 ngày, hai khoá song song theo `kid`; siêu dữ liệu `signing_keys` lưu trạng thái/public jwk, khoá riêng chỉ ở secrets store (migration `0002`) |
| kết nối realtime | ghế dùng resume token của ghế (30); tài khoản v1.2 dùng ticket dùng một lần ttl 60 giây qua `hello.accountTicket` để access token không vào url hay khung websocket |

quyền:

| hành động | guest | người chơi có tài khoản | moderator |
| --- | --- | --- | --- |
| chơi bot, tại chỗ, phòng riêng | có | có | có |
| tính điểm xếp hạng | không | có | có |
| chat | có, bị lọc | có, bị lọc | có |
| báo cáo người chơi | có | có | có |
| xem hàng đợi báo cáo | không | không | có |
| mute hoặc cấm tạm | không | không | có, tối đa 7 ngày |
| xoá dữ liệu của mình | có | có | có |

- bảng `auth_sessions` (migration `0002`) lưu **hash** của refresh token theo họ `family_id` với `rotated_at`/`revoked_at`/`replaced_by`: mỗi lần dùng xoay token, phát hiện dùng lại token cũ thì thu hồi cả họ và buộc đăng nhập lại; bảng `guest_account_links` lưu hash guest id → account id; cron xoá `auth_sessions` quá hạn 30 ngày.
- replay chỉ truy xuất được khi caller trình được resume token của ghế qua cookie `zl_resume` (`httpOnly`, hoặc header `Authorization: Bearer <resumeToken>` cho client cũ) khớp `match_players.participant_token_hash`; cờ `PUBLIC_REPLAY_ENABLED` không bao giờ mở quyền cho người ngoài ván (`risk-012`, `adr-0042`, `test-sec-016`). Token không bao giờ vào URL/chat/log. Ticket tài khoản cho WebSocket cũng dùng một lần, TTL 60 giây (`hello.accountTicket`), để access token không bao giờ đi qua URL hay WebSocket frame.
- `v1.2` đã triển khai toàn bộ bảng xác thực ở trên tại `workers/room/auth.ts`: `/api/auth/start|callback|token|me|link-guest|ws-ticket|delete|logout`; endpoint fail-closed khi thiếu secrets OIDC hoặc khoá ký, `GET /api/auth/config` chỉ liệt kê provider thật sự được cấu hình. Trên prod (2026-12-28), `signingReady: true` và Google đã bật (`providers: ["google"]`) qua Infisical `/oidc` + `deploy-worker`; Apple chưa có `OIDC_APPLE_*` (pending tài khoản Apple Developer); guest vẫn chơi mọi chế độ nhưng không xuất hiện trên bảng xếp hạng.
- kiểm tra quyền ở worker hoặc do, không ở client.
- mỗi command kiểm tra người gửi có sở hữu ghế không.
- không có vai trò admin ở v1.1 và v1.2 ngoài host phòng; thao tác kiểm duyệt do người vận hành làm trực tiếp trên d1, có ghi audit.

## fair play

| cơ chế | mô tả |
| --- | --- |
| server-authoritative | xúc xắc, luật và đồng hồ đều do server |
| cam kết seed | `sha256(seed)` công bố trước ván, seed lộ khi kết thúc (11) |
| replay audit | mọi ván online có event log 30 ngày, dựng lại được |
| phát hiện thống kê | tỷ lệ thắng và thời gian phản hồi bất thường |
| nhiều tài khoản | heuristic theo ip, asn, thiết bị và đồ thị cặp đấu lặp lại |
| cổng vào bảng xếp hạng | cần tài khoản liên kết và tối thiểu 10 ván đủ điều kiện |

ngưỡng cảnh báo để xem xét thủ công: thắng trên 70% trong 50 ván trở lên, hoặc trên 90% trong 20 ván trở lên. ván bị gắn cờ vẫn chơi tiếp được nhưng không cộng điểm cho đến khi xem xong.

hai bề mặt client thêm ở đợt này không nới lỏng biên giới trên. Bàn 2d khi thiếu WebGL hoặc mất drawing context (`req-cli-018`) chỉ vẽ lại danh sách nước mà server đã cho chính ghế đó và gọi lại đúng handler của phiên đang chạy, nên nó không mở thêm thông tin riêng tư nào và không cho đi hộ ghế khác. Màn kết quả online (`req-proto-016`) chỉ hiển thị những gì đã nằm trong `matchended` gửi cho các ghế trong ván, gồm cả nhãn bỏ cuộc của ghế rời giữa trận, không suy thêm dữ liệu cá nhân (`req-sec-009`).

## bảng xếp hạng và chống lạm dụng

điều kiện tính điểm (sáu điều kiện ở 01 §6.3, hàm ở 32) và giới hạn chống cày điểm (3 ván mỗi cặp mỗi tuần, 3 đối thủ, 10 ván, `pair_history`) ở 33. điểm theo thứ hạng, không elo: [adr-0008](adr/ADR-0008-leaderboard-scoring.md).

- guest không xuất hiện trên bảng xếp hạng.
- ván có ghế bot tiếp quản vẫn tính; ghế `forfeited` xếp cuối nhưng ván vẫn tính cho người còn lại.
- bảng xếp hạng nằm sau cờ `leaderboard`; từ v1.2.0 (2026-12-22) cờ `LEADERBOARD_ENABLED = "true"` đã bật cùng endpoint `GET /api/leaderboard`; bật/tắt cờ là quyết định phát hành, không phải quyết định kỹ thuật.
- mọi ván vẫn ghi lịch sử và `ranking_eligible` dù bảng chưa hiển thị.

## chat và kiểm duyệt

### lọc

- danh sách từ cấm cho cả ba ngôn ngữ vi, en, ru (DIA-188: mở rộng từ 11 lên bộ cụm từ, từ rút gọn và từ đơn đã chuẩn hoá); chuẩn hoá NFKD, bỏ dấu tiếng việt và chữ `đ`, gập homoglyph Cyrillic/Hy Lạp và leetspeak số, rồi so trên cả dạng có ranh giới từ lẫn dạng đã bỏ dấu phân cách nên chặn được `địt mẹ`, `d.i.t m.e`, `d ị t m ẹ`, `d1t m3`, `f u c k`, `dm`, `d.m`, `v1`, `cука`, `с у к а`, `блять`; giữ nguyên sanitize hiện có và tránh lỗi dương tính với tên phổ biến (`Huy`, `Huỳnh`, `admin`, `dim light`) (`test-sec-040`).
- chặn link, chuỗi quá dài, ký tự điều khiển.
- tên hiển thị, tên phòng và chat dùng chung một bộ lọc.

### báo cáo

```
người chơi bấm báo cáo
  → reports: open, giữ 90 ngày
  → hàng đợi còn xử lý được?
       có  → xử lý thủ công trong 7 ngày
       không → tắt chat trước khi nhận thêm người chơi
  → actioned hoặc dismissed, có ghi audit
```

- báo cáo lưu: người báo, người bị báo, ván, `seq` tin nhắn, bản sao nội dung, thời điểm.
- mục tiêu xử lý **7 ngày**. nếu hàng đợi vượt khả năng xử lý thủ công thì **must** tắt chat trước khi nhận thêm người chơi.
- **truy vấn và quy trình cho người vận hành** (đếm `reports_open`, lấy báo cáo quá hạn 7 ngày, đóng `actioned`/`dismissed` có audit, rà soát báo cáo sai lặp lại) nằm ở [runbook p2 báo cáo](41-operations-delivery.md#runbook-p2-bao-cao); metric `reports_open` và cảnh báo `p2-reports` (> 50) do `scripts/monitor-slo.mjs` đo mỗi 5 phút (`test-sec-041`).
- lạm dụng nút báo cáo bị khống chế bởi `report_1m` (10 lần/phút, kiểm cả băm ip lẫn guest id); báo cáo sai `dismissed` lặp lại được rà soát theo `reporter_id` trong runbook để cân nhắc mute/ban theo mục hình phạt.
- chặn theo từng ghế hoặc từng người là việc của v1.2.

### hình phạt

| mức | thời hạn | ai áp dụng |
| --- | --- | --- |
| cảnh cáo | — | moderator |
| mute chat | 24 giờ hoặc 7 ngày | moderator |
| cấm chơi phòng online | 7 hoặc 30 ngày | moderator |

- mọi hình phạt **must** có lý do, người thực hiện và thời điểm, ghi vào audit.
- người chơi **must** có đường khiếu nại; phản hồi trong 7 ngày.
- không tiết lộ danh tính người báo cáo.

## dữ liệu và quyền riêng tư

### dữ liệu ở d1

- định danh tài khoản opaque, tên hiển thị, con giáp, nhà cung cấp và mã người dùng phía provider.
- hash refresh token (`auth_sessions`), hash guest id (`guest_account_links`), state OAuth/PKCE tạm (`auth_pending`), hash mã đổi phiên/ticket WS (`auth_exchange_codes`, `auth_ws_tickets`), khoá ký công khai (`signing_keys`).
- lịch sử ván, thành tích, điểm xếp hạng, lịch sử cặp.
- báo cáo kiểm duyệt (kèm bản sao tin bị báo cáo).

### dữ liệu trên thiết bị

- guest id, cài đặt, 30 ván gần nhất, thành tích guest (21).
- resume token phòng online trong cookie `zl_resume` (`httpOnly`, `secure`, do Worker đặt; JavaScript không đọc được), không trong url và không trong chat; `localStorage` chỉ giữ mã phòng đã chơi gần nhất.
- refresh token tài khoản trong cookie `httpOnly`/`secure` (`zl_refresh`); access token chỉ trong bộ nhớ, không vào `localStorage`.

### ip

- chỉ dùng cho rate limit và chống lạm dụng (bucket theo IP băm hoặc guest id trong `RATE_SHARD`).
- **must not** lưu lâu dài; bucket quá **24 giờ** bị prune khi ghi.
- log không chứa ip thô.

### xoá tài khoản

- người chơi có tài khoản **must** yêu cầu được xoá tài khoản và dữ liệu liên quan.
- từ v1.2.0: `POST /api/auth/delete` (nút **Xoá tài khoản** trong Cài đặt) xoá mềm ngay — đổi `display_name` thành `Deleted player`, `provider_sub` thành `deleted:<id>`, thu hồi toàn bộ `auth_sessions`, xoá `guest_account_links`; cron xoá cứng `accounts` cùng `auth_sessions`/`guest_account_links`/`auth_ws_tickets`/`auth_exchange_codes` sau 30 ngày (`req-sec-008`, `test-sec-008`).
- giữ kết quả ván (`match_players`, `leaderboard`) ở dạng ẩn danh theo `account_id` opaque để bảo toàn lịch sử bảng xếp hạng; không xoá `match_events` (tự hết hạn sau 30 ngày) hay `reports` (90 ngày sau khi đóng).
- dữ liệu không gắn tài khoản (guest) hoặc yêu cầu bổ sung: gửi email tới `diaryofagianna@gmail.com`, xử lý trong 30 ngày; dữ liệu đã xoá khỏi D1 có thể còn trong bản sao lưu mã hoá age tối đa 30 ngày.
- trang thông tin dữ liệu nói rõ dữ liệu nào ở thiết bị, dữ liệu nào ở server.

### trẻ vị thành niên

- tối thiểu 13 tuổi; 16 tuổi ở nơi luật yêu cầu.
- không quảng cáo, không mua bán, chat bị lọc mặc định.
- phát hiện tài khoản dưới tuổi tối thiểu thì khoá và xoá dữ liệu.

## bí mật

| bí mật | lưu ở | xoay |
| --- | --- | --- |
| khoá ký access token | cloudflare secrets store | 90 ngày |
| client secret của oidc | infisical `zodiacludo-worker-deploy` path `/oidc` (nguồn chuẩn) → cloudflare worker secret qua `deploy-worker` | 180 ngày |
| token triển khai cho ci | github oidc, ngắn hạn theo job | mỗi job |
| thông tin d1 | binding của worker, không có secret rời | — |

- không secret trong repo, không secret trong biến build của client.
- ci dùng oidc federation, không lưu token dài hạn.

## log an toàn

- **must not** log: access token, refresh token, resume token, seed, email, ip thô, nội dung chat đầy đủ.
- **must** log: `traceId`, `userId` (mã tài khoản opaque `acc_…`), `matchId`, `cmd`, `errorCode`, độ trễ.
- có test tự động kiểm mẫu log (`test-sec-009`).

## checklist tuân thủ

- [x] không secret trong repo; CI chạy `gitleaks detect --source . --no-git --redact` (ngoại lệ duy nhất: tên khoá localStorage `GUEST_ID_STORAGE_KEY` trong `.gitleaksignore`) và `npm run test:sec` **sau build**, quét `dist/` rồi fail nếu thiếu artifact (`scripts/scan-secrets.mjs`, `test-sec-001`).
- [ ] phụ thuộc không có lỗ hổng high hoặc critical chưa xử lý.
- [ ] csp chặt, `script-src` không có `unsafe-inline` và `unsafe-eval`.
- [ ] cookie `httpOnly`, `secure`, `sameSite`.
- [ ] rate limit hoạt động ở biên.
- [ ] log không chứa dữ liệu cá nhân, có test.
- [x] trang chính sách dữ liệu tồn tại ([privacy-policy.md](privacy-policy.md), 2026-12-22, bản v1.2); cơ chế xoá dữ liệu cục bộ và yêu cầu xoá máy chủ trong 30 ngày được ghi rõ. Xoá tài khoản tự phục vụ là v1.2 (không có tài khoản ở v1.1): đã có nút **Xoá tài khoản** + `POST /api/auth/delete`, soft-delete ngay và purge cứng sau 30 ngày (`test-sec-008`).
- [ ] kiểm tra quyền ở worker hoặc do cho mọi command.
- [ ] diễn tập khôi phục trong 90 ngày gần nhất (41).

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-sec-001 | frontend không chứa secret; ci quét `dist/` | test-sec-001 |
| req-sec-002 | kiểm tra `origin` cho websocket và mọi route phòng; vòng lặp lại chỉ khi bật cờ dev; cửa origin nằm ở Worker trước khi đánh thức DO/đọc D1 | test-sec-002, test-sec-024, test-sec-026, test-sec-027, test-sec-030 |
| req-sec-003 | csp đúng, không `unsafe-eval` | test-sec-003 |
| req-sec-004 | chat và tên hiển thị được làm sạch, không html, chặn biến thể lách blocklist | test-sec-005, test-sec-040 |
| req-sec-005 | rate limit theo bảng ở trên, theo cả ip lẫn guest id cho chat/reaction | test-sec-015, test-sec-039; dự kiến: load-004 |
| req-sec-006 | báo cáo giữ 90 ngày, mục tiêu xử lý 7 ngày, có truy vấn/runbook cho người vận hành | test-sec-006, test-sec-039, test-sec-041 |
| req-sec-007 | ip xoá sau 24 giờ, log không có ip thô | test-sec-009; dự kiến: sec-007 |
| req-sec-008 | xoá tài khoản trong 30 ngày | test-sec-008 |
| req-sec-009 | danh mục dữ liệu cá nhân đúng, không thừa | test-sec-009 |
| req-sec-010 | dò mã phòng bị giới hạn, không tạo dữ liệu rác | test-sec-010, test-sec-028 |
| req-sec-011 | resume token không lộ trong url, chat hay log | test-sec-004 |
| req-sec-012 | client không gửi và không quyết định giá trị xúc xắc | test-sec-011 |

### phần bản cũ không dùng

| bản cũ | bản hiện tại | lý do |
| --- | --- | --- |
| ws ticket dùng một lần, ttl 60 s cấp cho ghế | resume token của ghế; ticket tài khoản dùng một lần ttl 60 s chỉ để gắn tài khoản (v1.2) | 30; ticket tài khoản không thay resume token của ghế |
| access 15 phút cộng refresh rotate | giữ, nhưng chỉ từ v1.2 | 01 §6.2: chưa có tài khoản ở v1.1 |
| ip lưu 30 ngày dạng băm | ip xoá sau 24 giờ | 32: chỉ dùng cho rate limit |
| event log casual 90 ngày, ranked 2 năm trong r2 | `match_events` 30 ngày trong d1 | 32 và 33 |
| ranked mở cho người chơi có tài khoản ngay | bảng xếp hạng sau cờ, mở ở v1.2 | 01 §6.3 |
| `rating_delta = 0` chờ công thức | điểm theo thứ hạng | [adr-0008](adr/ADR-0008-leaderboard-scoring.md) |
| chat 1 tin mỗi 2 giây | 5 tin mỗi 10 giây | thống nhất với 30 |
| vai trò admin với mfa và hostname riêng | chưa có | chưa có bề mặt quản trị nào ở v1.x |
| cloudflare turnstile khi tạo tài khoản guest | chưa cần | rate limit đã đủ ở quy mô 100 phòng |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | viết theo bản bảo mật mới: mối đe doạ, stride, biên giới tin cậy, csp, rate limit, xác thực v1.2, fair play, kiểm duyệt, dữ liệu cá nhân, bí mật, log, checklist, 12 yêu cầu | openhands |
| 2026-12-20 | ghi bảng phần bản cũ bị thay thế; nêu `frame-ancestors` không có tác dụng trong thẻ meta | openhands |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | rate limit tạo/tham gia phòng chuyển sang shard do theo actor; ip chỉ dùng dưới dạng băm ổn định (adr-0043) | diaryofagianna |
| 2026-12-22 | sau review: shard kiểm cả băm ip lẫn guest id, prune bucket 24 giờ trước khi ghi | diaryofagianna |
| 2026-12-22 | thống nhất ngưỡng 10 ván/ `LIMIT 100` theo adr-0008; ghi schema auth `0002` và replay fail-closed | diaryofagianna |
| 2026-12-22 | làm rõ ws ticket: ghế dùng resume token; ticket tài khoản v1.2 dùng một lần ttl 60 s qua `hello.accountTicket` | diaryofagianna |
| 2026-12-22 | đồng bộ với v1.2.0: risk-012 cập nhật cờ replay bật nhưng participant-gated; leaderboard bật; ghi hiện trạng OIDC `providers: []`; bổ sung dữ liệu auth ở D1, 30 ván local, xoá tài khoản tự phục vụ + purge 30 ngày; checklist privacy v1.2 | diaryofagianna |
| 2026-12-22 | ghi rõ bucket rate limit `RATE_SHARD` prune 24 giờ khi ghi, có thể dùng guest id thô làm khoá | diaryofagianna |
| 2026-12-23 | siết `req-sec-002`: origin vòng lặp lại là cửa sau dev theo cờ `ALLOW_LOCALHOST_ORIGINS` (mặc định tắt) ở CORS, `redirect_uri` và `postMessage`; tra mã phòng phải kèm origin hợp lệ và bị giới hạn 60 lần mỗi phút theo ip băm (`test-sec-026/027/028`) | diaryofagianna |
| 2026-12-23 | rate limit tạo/tham gia/reconnect kiểm cả bucket IP băm lẫn guest id; guest id không còn thay được bucket IP | diaryofagianna |
| 2026-12-23 | báo cáo chat ghi hàng đợi `reports` ở D1 (người báo, người bị báo, ván, seq + bản sao tin, 90 ngày), có rate limit 10/phút; HUD online gửi `report` và nút emoji gửi đúng nội dung | diaryofagianna |
| 2026-12-23 | resume token phòng online chuyển sang cookie HttpOnly `zl_resume`; replay nhận cookie hoặc Bearer cũ (risk-016) | diaryofagianna |
| 2026-12-24 | ghi biên giới tin cậy cho hai bề mặt client mới: bàn 2d chỉ tái hiển thị `legalMoves` của chính ghế, màn kết quả online chỉ hiển thị dữ liệu đã broadcast trong `matchended` | diaryofagianna |
| 2026-12-24 | `req-sec-002` dời cửa origin vào Worker: `isWorkerOriginGatedRoute` khớp `/api/rooms/:code`, `/room/:code`, `/api/matches/:id/replay`, `/api/leaderboard`; origin lạ nhận 403 ngay ở router nên không đánh thức room DO, không gọi `RATE_SHARD` và không chạm D1; `/health` và `/api/auth/*` giữ nguyên, room DO vẫn kiểm lại (`test-sec-030`) | diaryofagianna |
| 2026-12-24 | P1 bảo mật: `GET /api/auth/start` giới hạn 10/10 phút + 30/ngày theo ip băm trên `RATE_SHARD` trước khi ghi `auth_pending` (`test-sec-031`); POST `/api/auth/*` đổi phiên bắt buộc `application/json` để chặn simple request CSRF (`test-sec-032`); bước bot lỗi lùi alarm theo cấp số nhân 250 ms→30 s, dừng alarm tức thì sau 6 lần và phục hồi khi thành công (`test-e2e-033`) | diaryofagianna |
| 2026-12-24 | DIA-181: cờ dev-only `E2E_RATE_LIMIT_RELAXED` nhân trần luật shard ×10 **chỉ khi** `ALLOW_LOCALHOST_ORIGINS` bật, để bộ online E2E không cạn `create_10m` khi `test-e2e-021` retry; production không đổi (`test-sec-037`) | diaryofagianna |
| 2026-12-25 | `req-sec-005` repoint sang `test-sec-015` và `req-sec-007` sang `test-sec-009` (bộ lọc log thô đã có test), giữ `dự kiến: load-004` và `dự kiến: sec-007` cho hai vế chưa đo; bảng vào phạm vi `check:trace:audit` | diaryofagianna |
| 2026-12-26 | DIA-188 (risk-009): `handleChat`/`handleReaction` chuyển sang `checkActorRate` kiểm cả băm ip lẫn guest id; mở rộng blocklist + chuẩn hoá NFKD/`đ`/homoglyph/leetspeak/bỏ dấu phân cách chống lách mà giữ sanitize và tránh lỗi dương tính; thêm runbook p2 báo cáo ở 41 (truy vấn `reports_open`, quá hạn 7 ngày, đóng báo cáo có audit, rà soát báo cáo sai) (`test-sec-039/040/041`) | diaryofagianna |
