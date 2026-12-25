# ADR-0015 · hai xúc xắc: chọn tổng hoặc tách, tách theo ràng buộc cực đại

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

cho bỏ viên xúc xắc thì luật khó đoán; cấm tách thì mất chiều sâu chiến thuật.

## quyết định

người chơi chọn tổng hoặc tách; khi tách, nước đi đầu chỉ hợp lệ nếu thuộc một chuỗi dùng nhiều viên nhất.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| chỉ dùng tổng | đơn giản | bỏ phí một viên, mất chiến thuật |
| tách tự do, được bỏ viên | linh hoạt | không kiểm soát được số nước |

## hệ quả

- phải liệt kê toàn bộ chuỗi (`enumerateSplit`), tối đa 64 lá.
- ngân sách dưới 0.5 ms p99 (11).

liên kết: 10 §7; req-dice-006..009; test-unit-020, dự kiến: prop-002.
