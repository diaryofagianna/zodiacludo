# ADR-0021 · bốn trường trạng thái ghế và `controllerEpoch`

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

một trường connected không đủ: cần biết ghế do người hay bot điều khiển, và lệnh cũ không được áp sau khi quyền đổi.

## quyết định

bốn trường tách biệt; mỗi lần controller đổi thì `controllerEpoch` tăng; lệnh mang epoch cũ bị từ chối.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| một trường connected | ít trường | không phân biệt bot cấu hình với bot tiếp quản |
| không có epoch | ít dữ liệu | lệnh của người chơi cũ áp sau khi bot đã đi |

## hệ quả

- mọi command mang epoch (11).
- bất biến inv-11: epoch không giảm.

liên kết: 31; req-seat-001, req-seat-002; dự kiến: unit-040, test-proto-005.
