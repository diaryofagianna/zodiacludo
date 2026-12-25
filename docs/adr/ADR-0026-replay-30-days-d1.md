# ADR-0026 · replay chép sang d1, giữ 30 ngày

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| superseded | 2026-12-20 | diaryofagianna | — |

> 2026-12-22: phần tiếp cận replay online trong v1.1 bị thay thế bởi [adr-0042](ADR-0042-replay-online-deferred-to-v1.2.md) (dời sang v1.2); phần archive/retention 30 ngày của adr này vẫn có hiệu lực.

## bối cảnh

tranh chấp về một ván cần dựng lại được, nhưng lưu mãi thì tốn và tăng rủi ro dữ liệu cá nhân.

## quyết định

khi ván kết thúc, chép event sang `match_events` trong d1 với `replayExpiresAt = endedAt + 30 ngày`; cron xoá sau hạn.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| lưu ở r2 hai năm | giữ lâu | thêm dịch vụ, dữ liệu cá nhân lâu dài |
| không lưu replay | riêng tư nhất | không giải quyết tranh chấp |

## hệ quả

- 30 ngày là giới hạn cứng, cron phải chạy đúng (33).
- replay phải dựng lại bằng cùng `rulesVersion`.

> cập nhật 2026-12-22: quyết định chép event sang D1 và giữ 30 ngày vẫn có hiệu lực và đã chạy trên production. Phần người chơi truy xuất replay trong v1.1 bị thay thế bởi [adr-0042](ADR-0042-replay-online-deferred-to-v1.2.md); `ac-27` / `test-e2e-013` chuyển sang v1.2.

liên kết: 30, 33; req-be-004; adr-0042; test-e2e-013 (v1.2).

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-139: chuẩn hoá cột `thay thế` ở bảng đầu file theo chiều ADR mới → ADR bị thay thế (xem quy tắc `60`); trạng thái vòng đời không đổi | diaryofagianna |
