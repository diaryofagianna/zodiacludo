# ADR-0026 · replay chép sang d1, giữ 30 ngày

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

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

liên kết: 30, 33; req-be-004; test-e2e-013.
