# ADR-0020 · xếp hạng nhóm a/b cộng điểm tiến độ

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

người bỏ ván không được xếp trên người chơi đến cuối; ván có thể kết thúc khi mới một người về đích.

## quyết định

hai nhóm a và b; trong nhóm xếp theo số quân hoàn tất rồi điểm tiến độ; native-bot bị loại khỏi xếp hạng.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| chỉ theo số quân hoàn tất | đơn giản | rất nhiều đồng hạng |
| theo thời điểm về đích | dễ hiểu | người chưa về đích không có thứ hạng |

## hệ quả

- cần một công thức điểm tiến độ duy nhất (10 §9.4).
- `rank` và `tiedRank` là thứ hạng cạnh tranh.

liên kết: 10 §9; req-rule-018; test-unit-017.
