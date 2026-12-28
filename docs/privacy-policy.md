# Chính sách dữ liệu — Zodiac Ludo

Cập nhật: 2026-12-22 · áp dụng cho bản v1.2.0 (phòng online, chat/báo cáo, tài khoản liên kết, bảng xếp hạng, replay online) · tiếng Việt là bản gốc.

Trang này nói ngắn gọn dữ liệu nào được tạo ra khi bạn chơi, được giữ bao lâu và bạn làm gì được với dữ liệu đó. Không bắt buộc có tài khoản: bạn vẫn chơi bot/tại chỗ hoặc phòng online bằng guest id và resume token. Đăng nhập Google hoặc Apple là tuỳ chọn để liên kết guest id của thiết bị với tài khoản và tham gia bảng xếp hạng; phần lớn dữ liệu chơi vẫn nằm trên thiết bị của bạn. Trên prod hiện tại (2026-12-28), đăng nhập Google đã được bật (`/api/auth/config` trả `providers: ["google"]`), còn đăng nhập Apple chưa được cấu hình (chờ tài khoản Apple Developer); phần mô tả dưới đây áp dụng cho từng provider khi được bật.

## 1. Dữ liệu trên thiết bị

| dữ liệu | nơi lưu | mục đích | cách xoá |
| --- | --- | --- | --- |
| guest id (UUID v4) | `localStorage` (`zodiacludo.guestId.v1`) | nhận diện lượt chơi máy, không dùng làm bằng chứng sở hữu ghế; gửi trong `hello` khi chơi online (actor/giới hạn tần suất) và khi bắt đầu đăng nhập để liên kết tài khoản | xoá dữ liệu trang web trong trình duyệt |
| cài đặt âm thanh/hiệu ứng/camera, ngôn ngữ, nhân vật đã chọn | `localStorage` | giữ tuỳ chọn giữa các lần chơi | xoá dữ liệu trang web |
| lịch sử ván local và replay (command log) | `localStorage` (`zodiacludo.profile.v1`), tối đa 30 ván gần đây | xem lại ván đã chơi tại chỗ | xoá dữ liệu trang web |
| mã phòng đã chơi gần nhất | `localStorage` (`zodiacludo.online.resume.v1`) | hiện nút quay lại phòng sau khi tải lại | xoá dữ liệu trang web |
| resume token của ghế online | cookie `zl_resume` (`httpOnly`, `secure`, do Worker đặt) | kết nối lại vào ghế của bạn sau rớt mạng/tải lại | xoá cookie trình duyệt hoặc rời phòng (sau đó không resume được nữa) |
| phiên tài khoản: access token chỉ trong bộ nhớ, refresh token trong cookie `zl_refresh` (`httpOnly`, `secure`, đường dẫn `/api/auth`) | bộ nhớ trang và cookie do Worker đặt | duy trì đăng nhập Google/Apple giữa các lần tải trang | đăng xuất hoặc xoá tài khoản; xoá cookie trình duyệt |

Dữ liệu chơi ở bảng này (guest id, cài đặt, lịch sử) **không** được gửi lên máy chủ ở chế độ bot/tại chỗ; riêng phiên tài khoản chỉ được dùng khi bạn đăng nhập. Resume token nằm trong cookie `httpOnly` do Worker đặt và được trình duyệt gửi kèm handshake WebSocket; JavaScript trong trang không đọc được token (client cũ vẫn có thể gửi trong message `hello`). Khi xem lại ván, Worker đọc cookie đó hoặc header `Authorization`. Token tài khoản đi qua header `Authorization` hoặc cookie `httpOnly`; access token, refresh token và resume token không bao giờ nằm trong URL, chat hoặc log. Khi bạn bắt đầu đăng nhập, guest id của thiết bị được gửi kèm yêu cầu `/api/auth/start?guestId=…` để tạo liên kết; máy chủ chỉ lưu dạng băm SHA-256 (tạm trong `auth_pending` 10 phút và trong `guest_account_links`), không lưu guest id thô ở D1.

## 2. Dữ liệu trên máy chủ (khi chơi online hoặc dùng tài khoản)

| dữ liệu | nơi lưu | thời gian giữ |
| --- | --- | --- |
| tên ghế/tên hiển thị và guest id trong event log của ván | D1 `match_events` | 30 ngày kể từ lúc ván kết thúc, sau đó cron xoá |
| kết quả ván: lý do kết thúc, ghế thắng, hạng, điểm tiến độ; hash SHA-256 của resume token ghế để kiểm quyền xem lại ván | D1 `matches`, `match_players` | 2 năm (replay chỉ xem được trong 30 ngày đầu) |
| bảng xếp hạng: mã tài khoản, điểm, số ván đủ điều kiện, số thắng | D1 `leaderboard` | trong thời gian tài khoản hoạt động và tiếp tục được giữ dạng ẩn danh theo mã tài khoản sau khi xoá tài khoản để bảo toàn lịch sử bảng xếp hạng |
| tài khoản liên kết: mã tài khoản opaque, nhà cung cấp (Google/Apple), mã người dùng phía provider, tên hiển thị, con giáp | D1 `accounts` | đến khi bạn xoá tài khoản; khi xoá, tên hiển thị và mã provider được làm ẩn danh ngay, bản ghi và dữ liệu xác thực liên quan bị xoá cứng trong 30 ngày. Không lưu email hay mật khẩu; email trong ID token (nếu có) chỉ dùng tạm trong bộ nhớ để lấy phần trước `@` làm tên hiển thị khi provider không trả `name`, không ghi vào D1 hay log |
| phiên đăng nhập: hash SHA-256 của refresh token theo họ token, thời điểm xoay/thu hồi (không lưu token thô) | D1 `auth_sessions` | 30 ngày kể từ lúc cấp mỗi token (mỗi lần xoay tạo token mới với hạn 30 ngày), hoặc bị thu hồi ngay khi đăng xuất/xoá tài khoản/dùng lại token cũ |
| liên kết guest–tài khoản: hash SHA-256 của guest id | D1 `guest_account_links` | đến khi bạn xoá tài khoản; bị xoá ngay khi bạn xoá tài khoản (cron cũng dọn bản ghi có `unlinked_at` quá 90 ngày) |
| trạng thái đăng nhập tạm: `state`, `code_verifier`, `nonce` của OAuth/PKCE; mã đổi phiên dùng một lần; ticket WebSocket dùng một lần (chỉ lưu dạng băm của mã/ticket) | D1 `auth_pending`, `auth_exchange_codes`, `auth_ws_tickets` | `auth_pending` TTL 10 phút; mã đổi phiên và ticket TTL 60 giây; cron chạy hằng ngày xoá bản hết hạn và dọn bản đã dùng cũ hơn 90 ngày |
| khoá ký công khai (public JWK) cho access token; khoá riêng chỉ nằm trong Cloudflare secrets | D1 `signing_keys` | khoá cũ chuyển sang `retiring` sau 90 ngày và vẫn được giữ để xác minh access token; cron có lệnh dọn khoá `retired` quá 90 ngày nhưng code hiện chưa chuyển `retiring` → `retired` |
| hash SHA-256 của resume token (`resumeHash`) | state của Durable Object (phòng) | trong vòng đời phòng, tối đa 10 phút sau khi ván kết thúc |
| lịch sử cặp chống cày điểm: mã tài khoản, tuần, số ván tính điểm | D1 `pair_history` | 8 tuần |
| nội dung tin bị báo cáo, người báo cáo, người bị báo cáo, mã ván | D1 `reports` | 90 ngày sau khi đóng báo cáo |
| IP dùng cho giới hạn tần suất (chỉ lưu dạng băm ổn định, không lưu IP thô) | Durable Object `RATE_SHARD` (shard theo actor; khoá là IP đã băm hoặc guest id, lưu bộ đếm và mốc thời gian) | bucket quá 24 giờ bị prune khi ghi; không ghi vào D1 |
| log vận hành (đã khử token, email, IP thô và nội dung chat) | log Cloudflare | theo cấu hình lưu log của Cloudflare (7 ngày theo `docs/33`) |
| bản sao lưu D1 (export toàn bộ schema và dữ liệu, đã mã hoá age) | artifact GitHub Actions | 30 ngày kể từ lúc upload, sau đó GitHub tự xoá |

Máy chủ là Cloudflare Workers, Durable Objects và D1. Mã nguồn công khai. Từ 2026-12-22, bản export D1 dùng để sao lưu được mã hoá bằng age ngay trên máy chạy CI trước khi rời runner rồi lưu thành artifact của GitHub Actions trong 30 ngày; khoá riêng tư để giải mã không nằm trên GitHub. Vì repo công khai, bất kỳ ai cũng có thể tải bản mã hoá, nhưng không đọc được nội dung khi không có khoá.

**Replay online:** từ v1.2.0, event log của ván online được lưu 30 ngày và người trong ván có thể xem lại qua `GET /api/matches/{id}/replay`; trình duyệt gửi kèm cookie `zl_resume` (`httpOnly`) và Worker băm token để so với `match_players.participant_token_hash` (header `Authorization: Bearer` vẫn được chấp nhận cho client cũ). Người ngoài ván bị từ chối (`403 replay_forbidden`) kể cả khi cờ `PUBLIC_REPLAY_ENABLED = true` (xem [ADR-0042](adr/ADR-0042-replay-online-deferred-to-v1.2.md)). Ván lưu trước migration `0002` không có hash nên không xem lại được. Dữ liệu trong event log vẫn được tính là dữ liệu cá nhân trong thời gian lưu.

## 3. Quyền của bạn

- **Xoá dữ liệu cục bộ:** xoá dữ liệu trang web trong trình duyệt. Lịch sử, cài đặt và guest id sẽ biến mất; ván đang chơi không thể resume. Nếu đang đăng nhập, hãy **Đăng xuất** để thu hồi phiên trên máy chủ; xoá cookie `zl_refresh` của trang web chỉ đăng xuất thiết bị này.
- **Xoá tài khoản:** vào Cài đặt → Tài khoản → **Xoá tài khoản** (hoặc gọi `POST /api/auth/delete` khi đang đăng nhập). Tên hiển thị và mã liên kết provider bị làm ẩn danh ngay, phiên đăng nhập bị thu hồi, liên kết guest bị xoá; bản ghi tài khoản và dữ liệu xác thực liên quan được xoá cứng trong vòng 30 ngày (`req-sec-008`). Điểm bảng xếp hạng và kết quả ván vẫn được giữ gắn với mã tài khoản opaque (không còn tên hay định danh provider) để bảo toàn lịch sử bảng xếp hạng.
- **Yêu cầu xoá dữ liệu máy chủ (guest hoặc yêu cầu bổ sung):** gửi email tới `diaryofagianna@gmail.com` với nội dung "yêu cầu xoá dữ liệu" kèm mã ván hoặc guest id. Chúng tôi xoá các dòng liên quan trong vòng 30 ngày (`req-sec-008`). Dữ liệu đã xoá khỏi D1 có thể còn trong bản sao lưu mã hoá tối đa 30 ngày cho đến khi artifact hết hạn. Không gửi resume token hoặc refresh token qua email.
- **Báo cáo nội dung chat:** dùng nút báo cáo trong game; nội dung bị báo cáo được giữ 90 ngày sau khi báo cáo được đóng rồi xoá.
- **Đăng nhập và quyền chọn tài khoản:** đăng nhập dùng Google hoặc Apple qua OIDC; Zodiac Ludo không có mật khẩu riêng và không lưu email. Không đăng nhập vẫn chơi được mọi chế độ; guest không xuất hiện trên bảng xếp hạng.

## 4. Liên kết và thay đổi

Chính sách này bổ sung cho [40 · security, fair play & privacy](40-security-fair-play-privacy.md) (mối đe doạ, retention, cảnh báo) và [33 · data & persistence](33-data-persistence.md) (bảng và cơ chế xoá). Khi release đụng thêm dữ liệu cá nhân, tài liệu này phải được cập nhật trong cùng commit (`docs/41` checklist trước phát hành).

| ngày | thay đổi |
| --- | --- |
| 2026-12-22 | tạo trang cho v1.1: guest id cục bộ, resume token, event log 30 ngày, báo cáo 90 ngày, replay dời v1.2 theo adr-0042 |
| 2026-12-22 | bản sao lưu D1 chuyển từ nhánh git `backups/d1` sang artifact GitHub Actions mã hoá age, giữ 30 ngày; nêu rõ dữ liệu đã xoá có thể còn trong bản sao lưu mã hoá tối đa 30 ngày |
| 2026-12-22 | cập nhật cho v1.2: tài khoản Google/Apple tuỳ chọn, dữ liệu tài khoản/phiên đăng nhập/liên kết guest/khoá ký, bảng xếp hạng và lịch sử cặp, replay online đã bật nhưng chỉ người trong ván xem được, xoá tài khoản tự phục vụ và giữ kết quả ván ẩn danh |
| 2026-12-22 | làm rõ guest id gửi trong `/api/auth/start?guestId=…` và chỉ lưu dạng băm; retention thực tế của `guest_account_links`/`signing_keys` theo code |
| 2026-12-23 | resume token phòng online chuyển từ `localStorage` sang cookie HttpOnly `zl_resume`; replay xác thực bằng cookie |
