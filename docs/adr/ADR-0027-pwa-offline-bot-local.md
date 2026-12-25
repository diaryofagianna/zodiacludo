# ADR-0027 · pwa precache; offline chỉ cho bot và tại chỗ

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

người chơi hay mở game khi mạng yếu, nhưng ván online chạy offline thì không còn công bằng.

## quyết định

precache shell, mô hình và âm thanh; bot và tại chỗ chạy offline trong web worker; online must có mạng; service worker không cache websocket hay snapshot.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| offline mọi chế độ | tiện | phá tính server-authoritative |
| không hỗ trợ offline | đơn giản | mất trải nghiệm khi mạng yếu |

## hệ quả

- cần cờ chơi offline để precache khoảng 2 mb mô hình.
- cập nhật pwa phải có nhắc, không tự reload giữa ván.

liên kết: 21; req-cli-017; dự kiến: e2e-005.
