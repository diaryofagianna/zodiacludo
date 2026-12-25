# ADR-0027 · pwa precache; offline chỉ cho bot và tại chỗ

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

> 2026-12-25: cụm "trong web worker" ở mục quyết định được sửa bởi [adr-0049](ADR-0049-client-stack-and-main-thread-bot.md) — bot và ván tại chỗ chạy trên main thread của web app. Các phần còn lại (pwa precache, offline cho bot và tại chỗ, online bắt buộc có mạng, service worker không cache websocket/snapshot) giữ nguyên hiệu lực; adr này vẫn `approved`.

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

liên kết: 21; adr-0049; req-cli-017; dự kiến: e2e-005.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-82: sửa phần vị trí chạy bot/local theo adr-0049 (main thread thay web worker), giữ nguyên quyết định pwa offline và trạng thái `approved` | diaryofagianna |
