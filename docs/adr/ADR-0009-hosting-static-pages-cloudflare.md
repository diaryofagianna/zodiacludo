# ADR-0009 · nền tảng chạy: pages tĩnh và cloudflare

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

không có người vận hành server, ngân sách gần bằng không, nhưng phòng online cần websocket và state dùng chung.

## quyết định

frontend tĩnh trên github pages; phần online trên cloudflare. pages must not giữ secret; mọi thao tác đặc quyền ở worker hoặc do.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| node server tự dựng | kiểm soát toàn phần | phải vận hành, vá bảo mật, trả tiền server |
| vercel hoặc heroku | deploy dễ | không có durable object, websocket gói miễn phí bị giới hạn |

## hệ quả

- không có ssr, seo chỉ ở mức meta tag.
- csp phải đặt bằng thẻ meta và có giới hạn (40).
- chi phí phụ thuộc số phòng đồng thời (risk-001).

liên kết: 21, 32, 41; req-cli-002, req-ops-002.
