# ADR-0010 · bàn cờ: 52 ô, một quân mỗi ô, không ô an toàn

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

biến thể ludo khác nhau ở số ô an toàn và số quân mỗi ô; càng nhiều ngoại lệ thì càng khó giải thích và khó kiểm.

## quyết định

vòng ngoài 52 ô; mỗi ô tối đa một quân; không có ô an toàn và không có blockade; bàn 2–4 người dùng chung hình học.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| 8 ô an toàn cố định | giảm bị bắt liên tục | thêm khái niệm và nhánh kiểm thử, làm loãng luật |
| 2 quân mỗi ô | bàn đông vẫn đọc được | state phức tạp hơn, phải xử lý chồng quân |

## hệ quả

- bắt quân nhiều hơn biến thể có ô an toàn.
- mọi ô đều bị bắt, kể cả ô xuất phát và ô cửa (req-rule-019).
- ui không có biểu tượng ô an toàn.

liên kết: 10 §2.1; req-rule-001, req-rule-019; test-prop-001, test-unit-022.
