# ADR-0032 · guest lưu cục bộ, liên kết tài khoản theo quy tắc hợp nhất

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

bắt đăng ký trước khi chơi làm mất phần lớn người mới, nhưng không có đường nâng cấp thì người chơi mất dữ liệu.

## quyết định

guest id là uuid v4 trong localStorage; liên kết tài khoản giữ nguyên dữ liệu cục bộ; guest không lên bảng xếp hạng.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| bắt đăng nhập ngay | dữ liệu sạch | mất người chơi mới |
| không cho nâng cấp | đơn giản | mất lịch sử khi đổi thiết bị (risk-006) |

## hệ quả

- xoá dữ liệu trình duyệt là mất dữ liệu guest; phải nói rõ ở lần chơi đầu.
- bảng xếp hạng chỉ mở khi có tài khoản (v1.2).

liên kết: 01 §6.1, 01 §6.2, 33; req-prod-009; dự kiến: e2e-003.
