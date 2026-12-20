# ADR-0023 · resume token 128-bit, một kết nối mỗi ghế

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

không có tài khoản ở v1.1, nên quyền sở hữu ghế phải chứng minh bằng bí mật cấp lúc vào phòng.

## quyết định

server cấp token 128-bit khi tạo ghế, chỉ lưu hash; một kết nối mỗi token; token bị thu hồi khi rời trận.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| dùng guest id làm định danh | không cần token | guest id nằm trên thiết bị, dễ chia sẻ |
| ticket jwt ngắn hạn | an toàn hơn khi có tài khoản | thêm một round-trip, chưa cần |

## hệ quả

- token không được vào url công khai (q-009).
- mất token là mất ghế, không khôi phục.

liên kết: 30; req-seat-011, req-seat-012, req-proto-012; test-sec-004.
