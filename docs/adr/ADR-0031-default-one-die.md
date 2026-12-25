# ADR-0031 · mặc định một xúc xắc

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| superseded | 2026-12-20 | diaryofagianna | — |

> 2026-12-22: bị thay thế bởi [adr-0047](ADR-0047-default-two-dice.md) (mặc định hai xúc xắc).

## bối cảnh

ván đầu tiên phải hiểu được trong một lượt xem; hai xúc xắc thêm luật tổng và tách.

## quyết định

chủ phòng chọn 1 hoặc 2 xúc xắc, mặc định là 1, cố định trước khi ván bắt đầu.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| mặc định hai xúc xắc | nhiều chiến thuật | người mới phải học thêm luật tách |
| chọn ngẫu nhiên | công bằng | không ai biết mình sẽ chơi gì |

## hệ quả

- hai chế độ có nhịp và luật thưởng khác nhau (ADR-0040).
- ui thiết lập phải nói rõ khác biệt.

liên kết: 10, 01 §5.1; req-dice-002; dự kiến: unit-023.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-139: chuẩn hoá cột `thay thế` ở bảng đầu file theo chiều ADR mới → ADR bị thay thế (xem quy tắc `60`); trạng thái vòng đời không đổi | diaryofagianna |
