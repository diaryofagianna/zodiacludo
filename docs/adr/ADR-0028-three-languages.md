# ADR-0028 · ba ngôn ngữ vi, en, ru

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

thị trường mục tiêu gồm việt nam và cộng đồng nói tiếng nga; tiếng anh là mặc định kỹ thuật.

## quyết định

giao diện đủ ba ngôn ngữ; không hard-code chuỗi; thuật ngữ theo 03; fallback vi sang en rồi key.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| chỉ vi và en | ít công dịch | bỏ một phần đối tượng |
| dịch máy tự động | nhanh | sai thuật ngữ game, sai dấu tiếng việt |

## hệ quả

- chi phí dịch và kiểm layout tăng.
- font phải đủ dấu tiếng việt và cyrillic, kể cả trong texture 3d.

liên kết: 20, 03; req-cli-011, req-cli-012; test-i18n-001, test-i18n-002.
