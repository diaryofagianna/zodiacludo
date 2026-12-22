# Chính sách dữ liệu — Zodiac Ludo

Cập nhật: 2026-12-22 · áp dụng cho bản v1.1 (phòng online, chat/báo cáo) · tiếng Việt là bản gốc.

Trang này nói ngắn gọn dữ liệu nào được tạo ra khi bạn chơi, được giữ bao lâu và bạn làm gì được với dữ liệu đó. Không có tài khoản bắt buộc ở v1.1; phần lớn dữ liệu nằm ngay trên thiết bị của bạn.

## 1. Dữ liệu trên thiết bị

| dữ liệu | nơi lưu | mục đích | cách xoá |
| --- | --- | --- | --- |
| guest id (UUID v4) | `localStorage` của trình duyệt | nhận diện lượt chơi máy, không dùng làm bằng chứng sở hữu ghế | xoá dữ liệu trang web trong trình duyệt |
| cài đặt âm thanh/hiệu ứng/camera, ngôn ngữ | `localStorage` | giữ tuỳ chọn giữa các lần chơi | xoá dữ liệu trang web |
| lịch sử ván local và replay (command log) | `localStorage`, tối đa một số ván gần đây | xem lại ván đã chơi tại chỗ | xoá dữ liệu trang web |
| resume token của ghế online | `localStorage` | kết nối lại vào ghế của bạn sau rớt mạng | xoá dữ liệu trang web (sau đó không resume được nữa) |

Dữ liệu ở bảng này **không** được gửi lên máy chủ ở chế độ bot/tại chỗ. Token chỉ đi trong message `hello` của WebSocket, không bao giờ nằm trong URL, chat hoặc log.

## 2. Dữ liệu trên máy chủ (chỉ khi chơi online)

| dữ liệu | nơi lưu | thời gian giữ |
| --- | --- | --- |
| tên ghế/tên hiển thị và guest id trong event log của ván | D1 `match_events` | 30 ngày kể từ lúc ván kết thúc, sau đó cron xoá |
| kết quả ván: lý do kết thúc, ghế thắng, hạng, điểm tiến độ | D1 `matches`, `match_players` | 2 năm |
| hash SHA-256 của resume token (`resume_hash`) | state của Durable Object | trong vòng đời phòng, tối đa 10 phút sau khi ván kết thúc |
| nội dung tin bị báo cáo, người báo cáo, mã ván | D1 `reports` | 90 ngày sau khi đóng báo cáo |
| IP dùng cho giới hạn tần suất | bộ nhớ tạm của Worker/Durable Object | tối đa 24 giờ, không ghi vào D1 |
| log vận hành (đã khử token, email, IP thô và nội dung chat) | log Cloudflare | theo cấu hình lưu log của Cloudflare |
| bản sao lưu D1 (export toàn bộ schema và dữ liệu, đã mã hoá age) | artifact GitHub Actions | 30 ngày kể từ lúc upload, sau đó GitHub tự xoá |

Máy chủ là Cloudflare Workers, Durable Objects và D1. Mã nguồn công khai. Từ 2026-12-22, bản export D1 dùng để sao lưu được mã hoá bằng age ngay trên máy chạy CI trước khi rời runner rồi lưu thành artifact của GitHub Actions trong 30 ngày; khoá riêng tư để giải mã không nằm trên GitHub. Vì repo công khai, bất kỳ ai cũng có thể tải bản mã hoá, nhưng không đọc được nội dung khi không có khoá.

**Replay online:** v1.1 chỉ lưu event log 30 ngày; giao diện và endpoint xem lại chưa mở (`PUBLIC_REPLAY_ENABLED = false`, trả `403 replay_forbidden`). Việc truy xuất replay chuyển sang v1.2 theo [ADR-0042](adr/ADR-0042-replay-online-deferred-to-v1.2.md), kèm yêu cầu xác thực người trong ván trước khi bật. Dữ liệu vẫn được tính là dữ liệu cá nhân trong thời gian lưu.

## 3. Quyền của bạn

- **Xoá dữ liệu cục bộ:** xoá dữ liệu trang web trong trình duyệt. Lịch sử, cài đặt, guest id và resume token sẽ biến mất; ván đang chơi không thể resume.
- **Yêu cầu xoá dữ liệu máy chủ:** gửi email tới `diaryofagianna@gmail.com` với nội dung "yêu cầu xoá dữ liệu" kèm mã ván hoặc guest id. Chúng tôi xoá các dòng liên quan trong vòng 30 ngày (`req-sec-008`). Dữ liệu đã xoá khỏi D1 có thể còn trong bản sao lưu mã hoá tối đa 30 ngày cho đến khi artifact hết hạn. Không gửi resume token qua email.
- **Báo cáo nội dung chat:** dùng nút báo cáo trong game; nội dung bị báo cáo được giữ 90 ngày để xử lý rồi xoá.
- **Không có tài khoản ở v1.1:** liên kết tài khoản, đồng bộ thiết bị và cơ chế xoá tài khoản tự phục vụ là phạm vi v1.2.

## 4. Liên kết và thay đổi

Chính sách này bổ sung cho [40 · security, fair play & privacy](40-security-fair-play-privacy.md) (mối đe doạ, retention, cảnh báo) và [33 · data & persistence](33-data-persistence.md) (bảng và cơ chế xoá). Khi release đụng thêm dữ liệu cá nhân, tài liệu này phải được cập nhật trong cùng commit (`docs/41` checklist trước phát hành).

| ngày | thay đổi |
| --- | --- |
| 2026-12-22 | tạo trang cho v1.1: guest id cục bộ, resume token, event log 30 ngày, báo cáo 90 ngày, replay dời v1.2 theo adr-0042 |
| 2026-12-22 | bản sao lưu D1 chuyển từ nhánh git `backups/d1` sang artifact GitHub Actions mã hoá age, giữ 30 ngày; nêu rõ dữ liệu đã xoá có thể còn trong bản sao lưu mã hoá tối đa 30 ngày |
