# ADR-0030 · chat có lọc, báo cáo có hạn 7 ngày, tắt chat khi quá tải

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

chơi với người lạ cần chat để phối hợp, nhưng nội dung độc hại là rủi ro con người cao nhất.

## quyết định

chat tối đa 120 ký tự, lọc ba ngôn ngữ; báo cáo vào hàng đợi với mục tiêu 7 ngày; hàng đợi quá tải thì tắt chat trước khi nhận thêm người.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| không có chat | an toàn nhất | mất phối hợp và tính xã hội |
| chat tự do không lọc | đơn giản | rủi ro cao, cần người trực liên tục |

## hệ quả

- cần người trực kiểm duyệt; nếu không có thì phải tắt chat.
- chỉ lưu bản sao tin bị báo cáo (40).

liên kết: 40; req-sec-004, req-sec-006, req-proto-010; test-sec-005, test-sec-006.
