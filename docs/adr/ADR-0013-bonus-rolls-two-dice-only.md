# ADR-0013 · lượt thưởng chỉ có ở chế độ hai xúc xắc

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| superseded | 2026-12-21 | diaryofagianna | — |

> 2026-12-21: bị thay thế bởi [adr-0040](ADR-0040-bonus-roll-on-six-one-die.md); nội dung bên dưới giữ nguyên để tra lại.

## bối cảnh

lượt thưởng làm ván dài; ở chế độ một xúc xắc, mỗi lượt thưởng gần như nhân đôi thời gian của một người.

## quyết định

một xúc xắc không có lượt thưởng; hai xúc xắc thưởng khi bộ đôi hoặc cặp 1 và 6, tối đa 3 lần tung mỗi lượt gốc.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| thưởng khi ra 6 | quen thuộc | ván một xúc xắc dài gấp rưỡi |
| thưởng theo mọi cặp đôi | nhiều hành động | dễ vượt trần lượt |

## hệ quả

- hai chế độ có nhịp khác nhau rõ rệt; simulation báo cáo riêng (50).
- cần `rollsThisTurn` và `bonusRollsUsed` trong state (11).

liên kết: 10 §5; req-dice-003, req-dice-004; test-unit-024, test-unit-025.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-139: chuẩn hoá cột `thay thế` ở bảng đầu file theo chiều ADR mới → ADR bị thay thế (xem quy tắc `60`); trạng thái vòng đời không đổi | diaryofagianna |
