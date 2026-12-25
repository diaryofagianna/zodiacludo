# ADR-0040 · một xúc xắc thưởng lần tung khi ra 6

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-21 | diaryofagianna | [adr-0013](ADR-0013-bonus-rolls-two-dice-only.md) |

## bối cảnh

adr-0013 bỏ lượt thưởng ở chế độ một xúc xắc để ván không bị kéo dài. nhưng 10 vẫn mô tả "đổ 6 → được đổ tiếp" ở quy tắc 6 và ở e1, nên bộ luật tự mâu thuẫn: cùng một lần tung ra 6, mục bonus cấm thưởng còn quy tắc 6 cho thưởng. engine đã cài theo nhánh "đổ 6 được đổ tiếp" và bộ test khoá hành vi đó, nên sửa tài liệu rẻ hơn sửa code.

## quyết định

một xúc xắc thưởng thêm một lần tung khi ra 6; hai xúc xắc thưởng khi bộ đôi hoặc cặp 1 và 6. cả hai chế độ tối đa 3 lần tung mỗi lượt gốc, và lần tung thứ ba không tạo thêm lượt. ở một xúc xắc, ba lần 6 liên tiếp trong cùng một lượt kết thúc lượt ngay và lần 6 thứ ba không tạo nước đi; lần tung ra 6 mà không có nước hợp lệ thì mất lượt, không nhận thưởng.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| giữ adr-0013: một xúc xắc không thưởng | ván một xúc xắc ngắn hơn | phải sửa engine, test, quy tắc 6 và e1 của 10; người chơi quen "ra 6 đổ tiếp" sẽ thấy lạ |
| thưởng khi ra 6 (đã chọn) | khớp quy tắc 6, e1 và code hiện có; quen thuộc | ván một xúc xắc dài hơn, trần lượt gốc dễ chạm hơn |
| thưởng theo mọi cặp đôi | nhiều hành động | không áp dụng được cho một xúc xắc |

## hệ quả

- 10 viết lại mục bonus, dòng biến thể luật và `req-dice-011`; 50 sửa `test-unit-024`; 03 bỏ điều kiện thưởng do bắt quân và về đích.
- ván một xúc xắc dài hơn trước; simulation ở 50 báo cáo riêng từng chế độ.
- vẫn cần `rollsThisTurn` và `bonusRollsUsed` trong state (11); inv-09 giữ trần 3 lần tung.

liên kết: 10 mục bonus, 10 quy tắc 6, e1; adr-0013 (bị thay thế), adr-0014; req-dice-011; test-unit-024, test-unit-029.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-139: chuẩn hoá cột `thay thế` ở bảng đầu file theo chiều ADR mới → ADR bị thay thế (xem quy tắc `60`); trạng thái vòng đời không đổi | diaryofagianna |
