# ADR-0018 · không vượt nhau trong đường đích

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

đường đích hẹp; cho vượt thì thứ tự vào đích mất nghĩa và việc hiển thị rối.

## quyết định

quân vào đích trước luôn ở nấc cao hơn hoặc bằng; nước đi làm vượt quân cùng ghế bị từ chối.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| cho vượt | linh hoạt hơn | phá thứ tự, phải xử lý chồng quân |
| đường đích không giới hạn thứ tự | đơn giản | không còn ý nghĩa entry order |

## hệ quả

- bất biến inv-07 kiểm theo `entryOrder`.
- người chơi có thể bị chặn bởi quân của mình, phải hiện lý do.

liên kết: 10 §4; req-rule-014; dự kiến: prop-003.
