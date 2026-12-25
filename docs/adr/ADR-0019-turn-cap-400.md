# ADR-0019 · trần 400 lượt gốc mỗi ván

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| superseded | 2026-12-20 | diaryofagianna | — |

> 2026-12-21: bị thay thế bởi [adr-0041](ADR-0041-turn-cap-2000-winner-by-standings.md) (trần 2000 lượt gốc, chạm trần xét ghế dẫn đầu xếp hạng).

## bối cảnh

ván có thể không bao giờ kết thúc nếu không ai về đích, và phòng giữ durable object vô hạn.

## quyết định

ván kết thúc khi tổng lượt gốc chạm 400 với lý do `turn_cap`, xếp hạng theo 10 §9.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| không có trần | đơn giản | phòng treo, chi phí không kiểm soát |
| trần theo thời gian | gần trải nghiệm | phụ thuộc đồng hồ, khó tái lập trong test |

## hệ quả

- ván chạm trần không được tính điểm (01 §6.3).
- simulation báo cáo tỷ lệ chạm trần (50).

liên kết: 10 §9; req-rule-017; test-unit-016.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-139: chuẩn hoá cột `thay thế` ở bảng đầu file theo chiều ADR mới → ADR bị thay thế (xem quy tắc `60`); trạng thái vòng đời không đổi | diaryofagianna |
