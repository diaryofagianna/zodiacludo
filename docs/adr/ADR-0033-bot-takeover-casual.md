# ADR-0033 · bot tiếp quản ghế người luôn dùng mức casual

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

ghế bị bot tiếp quản không được chơi giỏi hơn người ngồi đó, nếu không thì mất mạng lại thành có lợi.

## quyết định

bot cấu hình sẵn theo mức chủ phòng chọn; bot tiếp quản do hết giờ, mất kết nối hoặc rời trận luôn dùng casual.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| dùng đúng mức của ghế | nhất quán | mất mạng có thể có lợi, bot smart thay người là bất công |
| bot ngẫu nhiên hoàn toàn | đơn giản | phá ván |

## hệ quả

- cần một hàm sinh nước đi duy nhất cho người, bot và server (req-eng-003).
- quyết định của bot phải ghi event kèm lý do.

liên kết: 12, 31; req-seat-006, req-eng-003; dự kiến: e2e-010, unit-032.
