# ADR-0022 · 45 giây phát hiện, 60 giây giữ chỗ, rồi bot tiếp quản

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

mất mạng là chuyện thường trên mobile; đuổi ngay thì tàn nhẫn, giữ mãi thì người khác phải chờ.

## quyết định

45 giây không khung hợp lệ thì đánh dấu disconnected; thêm 60 giây không resume thì bot tiếp quản; lấy lại bằng `take_control`.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| 30 giây rồi bot | nhanh | đuổi người chơi khi mạng chập chờn |
| giữ ghế đến hết ván | công bằng với người rớt mạng | ba người kia chờ vô hạn |

## hệ quả

- tối đa 105 giây trước khi bot tiếp quản.
- deadline do server phát (31).

liên kết: 31; req-seat-004, req-seat-007; test-e2e-008, test-e2e-009.
