# ADR-0029 · sau 60 giây thất bại thì dừng hẹn giờ tự thử

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| proposed | 2026-12-20 | diaryofagianna | — |

## bối cảnh

hai chỗ trong đặc tả nguồn nói ngược nhau; thử mãi cũng tốn pin và sinh log rác.

## quyết định

thử lại theo backoff tới 60 giây; sau đó chuyển disconnected và chỉ thử lại khi có sự kiện mạng hoặc người dùng bấm.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| thử mãi | có thể tự phục hồi muộn | tốn pin, log rác |
| dừng ngay khi lỗi | tiết kiệm | không quay lại được khi mạng có lại |

## hệ quả

- cần product duyệt trước khi coi là chốt.
- ui phải có nút vào lại trận.

liên kết: 30; req-proto-007.
