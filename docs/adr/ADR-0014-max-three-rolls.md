# ADR-0014 · tối đa 3 lần tung mỗi lượt gốc

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

không có trần thì chuỗi bộ đôi có thể kéo dài lượt vô hạn trên lý thuyết, và người khác phải chờ.

## quyết định

mỗi lượt gốc tối đa 3 lần tung, kể cả lượt thưởng; lần thứ ba không tạo thêm lượt thưởng.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| không giới hạn | đơn giản | rủi ro treo lượt |
| tối đa 5 lần | nhiều hành động hơn | ván dài, khó đoán |

## hệ quả

- bất biến inv-09 kiểm `rollsThisTurn` và `bonusRollsUsed`.

liên kết: 10 §5; req-dice-005; test-unit-026.
