# ADR-0016 · không vào đường đích trong cùng phiên tung sau khi tới cửa

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

nếu vừa tới cửa vừa vào đích trong một lần tung, quân nhảy qua ranh giới mà người chơi không kịp thấy.

## quyết định

quân tới ô cửa trong một phiên tung thì không được vào đường đích trong chính phiên đó.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| cho vào ngay | nhanh hơn | khó hiểu, khó hiển thị, dễ tranh cãi |
| cấm hẳn vào đích từ cửa | cực đoan | phá luật vào đích |

## hệ quả

- phiên tung phải giữ `reachedGate` (11).
- ui phải hiện lý do nước vào đích bị chặn (20).

liên kết: 10 §4; req-dice-010; test-unit-021.
