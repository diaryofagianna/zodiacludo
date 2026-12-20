# ADR-0025 · snapshot sau mỗi nước đi cộng event log đầy đủ

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

durable object có thể bị evict bất cứ lúc nào; khôi phục từ event log thuần sẽ chậm dần theo độ dài ván.

## quyết định

ghi state mới nhất sau mỗi nước đi cùng event trong một transaction; khôi phục bằng state cộng event có seq lớn hơn.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| snapshot mỗi 50 event | ít ghi hơn | khôi phục phải replay tới 50 event |
| chỉ event log | một nguồn duy nhất | khôi phục chậm |

## hệ quả

- storage lớn hơn state-only; state dưới 8 kb nên chấp nhận được.
- ghi state và event phải cùng transaction (32).

liên kết: 32; req-be-002, req-be-003; test-unit-041, test-unit-042.
