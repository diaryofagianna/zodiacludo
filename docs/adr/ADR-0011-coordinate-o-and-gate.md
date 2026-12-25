# ADR-0011 · toạ độ `o` 0..51 và ô cửa `o = 51`

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

cần một toạ độ duy nhất cho quân trên vòng ngoài, không lẫn với nấc trong đường đích.

## quyết định

quân trên vòng ngoài có `o` trong 0..51; ô xuất phát của ghế k là `13k`; ô cửa là `13k + 51`; chỉ vào đường đích từ ô cửa.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| một trường progress 0..57 | một con số cho mọi vị trí | gộp hai hệ toạ độ, phải suy ra bằng phép chia |
| đánh số 1..52 | khớp cách nói thông thường | lệch một đơn vị với mọi phép mod 52 |

## hệ quả

- phải kiểm tra riêng việc vượt cửa (req-rule-012).
- đường đích dùng `s` 1..6, không dùng `o`.

liên kết: 10 §2; req-rule-002, req-rule-012; dự kiến: unit-010.
