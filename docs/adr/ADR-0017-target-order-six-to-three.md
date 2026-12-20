# ADR-0017 · nấc đích giao 6, 5, 4, 3 theo thứ tự vào

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

nếu mọi quân dùng chung nấc 6, các quân sau sẽ chặn nhau và có thể kẹt gần đích.

## quyết định

lần đầu vào đường đích, quân được giao nấc kế tiếp theo thứ tự 6, 5, 4, 3; quân vào sau có nấc thấp hơn.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| mọi quân dùng nấc 6 | đơn giản | kẹt khi ba quân đã trong đích |
| người chơi tự chọn nấc | linh hoạt | thêm bước quyết định, dễ chọn sai |

## hệ quả

- phải lưu `target` và `entryOrder` (11).
- bất biến inv-06 kiểm thứ tự.

liên kết: 10 §4; req-rule-013; test-unit-014.
