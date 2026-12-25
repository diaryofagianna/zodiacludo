# ADR-0047 · mặc định hai xúc xắc

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-22 | diaryofagianna | [adr-0031](ADR-0031-default-one-die.md) |

## bối cảnh

adr-0031 chọn mặc định một xúc xắc để ván đầu dễ hiểu, và ghi nhận đánh đổi: hai xúc xắc thêm luật tổng/tách. nhưng ván một xúc xắc dài hơn rõ rệt. mô phỏng 300 ván `1 smart + 3 casual` ngày 2026-12-22 (luật giữ nguyên, chỉ đổi chế độ xúc xắc):

- một xúc xắc: trung vị 1.889 lượt gốc, 43% ván chạm trần 2000.
- hai xúc xắc: trung vị 1.104 lượt gốc, 6,3% ván chạm trần.

hai xúc xắc cũng cho nhiều quyết định hơn mỗi lượt (tổng, tách, thứ tự viên) mà không thêm trạng thái luật mới.

## quyết định

mặc định **hai xúc xắc** cho mọi ván mới: `DEFAULT_SETUP.diceMode = 'two'` ở client và `RoomCoreState.diceMode = 'two'` ở worker. chủ phòng vẫn đổi được sang một xúc xắc trước khi bắt đầu; chế độ đã chọn không đổi giữa trận (req-dice-002).

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| giữ mặc định một xúc xắc (adr-0031) | ván đầu đơn giản hơn | ván dài gấp rưỡi, dễ chạm trần |
| mặc định hai xúc xắc (đã chọn) | ván ngắn hơn, nhiều lựa chọn hơn mỗi lượt | người mới phải học luật tổng/tách |
| nhớ lựa chọn gần nhất của người chơi | đúng sở thích từng người | thêm trạng thái lưu, hành vi khác nhau giữa các thiết bị |

## hệ quả

- adr-0031 chuyển `superseded`.
- ui thiết lập vẫn hiển thị cả hai lựa chọn; các màn đã xếp nút hai xúc xắc trước.
- phòng online tạo mới mặc định hai xúc xắc kể cả khi client không gửi settings.
- `test:sim` vẫn chạy cả hai chế độ; không đổi luật hay bất biến nào.

liên kết: 10 biến thể luật; 01 §5.1; req-dice-002; dự kiến: unit-023; adr-0031; adr-0040.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-139: chuẩn hoá cột `thay thế` ở bảng đầu file theo chiều ADR mới → ADR bị thay thế (xem quy tắc `60`); trạng thái vòng đời không đổi | diaryofagianna |
