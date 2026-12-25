# ADR-0024 · mã phòng 6 ký tự, `idFromName`, không dùng kv

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

mã phòng phải đọc qua điện thoại và tra cứu tức thời; kv nhất quán cuối cùng nên có thể trả sai phòng.

## quyết định

6 ký tự trong bộ 32 ký tự không dễ nhầm; chuẩn hoá chữ hoa; phòng suy ra từ `idFromName`; không dùng kv hay d1 để tra mã.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| 8 ký tự | khó đoán hơn | khó đọc và gõ lại |
| dùng kv làm chỉ mục | tra cứu nhanh | có thể trả phòng chưa tồn tại |

## hệ quả

- 32⁶ khoảng 1,07 tỉ tổ hợp, cộng rate limit dò mã (40).
- mã không đổi sau khi tạo.

liên kết: 30, 31, 32; req-seat-010, req-be-009, req-sec-010; dự kiến: unit-044, test-sec-010.
