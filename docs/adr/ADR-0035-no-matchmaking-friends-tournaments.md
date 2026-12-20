# ADR-0035 · không matchmaking công khai, không bạn bè, không giải đấu

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| rejected | 2026-12-20 | diaryofagianna | — |

## bối cảnh

ba tính năng này xuất hiện trong bản nháp nhưng không có trong phạm vi sản phẩm: chỉ ba chế độ, phòng online là phòng riêng tư.

## quyết định

không thiết kế matchmaking, danh sách bạn bè hay giải đấu ở v1.x; phòng chỉ vào bằng mã hoặc liên kết mời.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| có matchmaking | tăng số ván | cần hàng đợi, chống farm; ngoài phạm vi |
| có giải đấu | nội dung dài hạn | cần lịch, luật riêng, người vận hành |

## hệ quả

- không có lobbydo, không có rating bucket, không có mùa giải.
- nếu sau này cần, phải mở ADR mới và sửa 01 §4.

liên kết: 01 §4, 01 §8.1.
