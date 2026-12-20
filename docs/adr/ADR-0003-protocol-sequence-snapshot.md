# ADR-0003 · giao thức: sequence và snapshot

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

phòng online (v1.1) trao đổi message qua websocket. message có thể tới sai thứ tự, bị gửi lại khi client thử lại, hoặc mất khi mạng chập chờn. người chơi rớt mạng phải nối lại và thấy đúng ván đang chơi, không phải ván dựng lại từ đầu.

ràng buộc:

- server là nguồn sự thật: client không được tự quyết kết quả xúc xắc hay nước đi hợp lệ.
- state ván có thể dựng lại từ snapshot cộng danh sách event, nên không cần gửi toàn bộ state mỗi lượt.
- message phải idempotent theo khóa do client sinh, vì client có thể thử lại sau khi timeout.
- giao thức phải có số phiên bản để từ chối client cũ một cách rõ ràng.

ràng buộc liên quan: 11 (command, event), 31 (trạng thái phòng), 40 (chống phát lại message), 50 (test giao thức).

## quyết định

chưa chốt. đề xuất:

- server cấp `seq` tăng dần cho mỗi message phát ra trong một phòng; client kiểm tra liên tục, thấy lỗ hổng thì xin snapshot thay vì đoán.
- khi join và khi reconnect, server gửi snapshot đầy đủ; trong lúc chơi bình thường chỉ gửi event.
- message từ client mang `msgid`; server ghi nhớ trong một cửa sổ ngắn và trả lại kết quả cũ khi gặp `msgid` trùng.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| seq do server cấp + snapshot khi có lỗ hổng | đơn giản, client tự phát hiện thiếu | cần client xử lý nhánh xin snapshot |
| server gửi toàn bộ state mỗi lượt | không cần sequence | tốn băng thông, khó thấy lỗi giao thức |
| client tự đánh số và server sắp xếp lại | không phụ thuộc server | client gian có thể chọn số, khó chống phát lại |
| không idempotency, dựa vào websocket | ít code | thử lại sau timeout sẽ đi hai lần |

## hệ quả

- 30 định nghĩa envelope có `seq` và `msgid`, danh mục message, mã lỗi khi lệch sequence.
- 31 quy định khi nào phát snapshot: join, reconnect, sau khi bot thay người.
- 40 dựa vào `msgid` và `seq` để chống phát lại.
- 50 có bộ test cho trùng message, lỗ hổng sequence và reconnect giữa ván.

chốt trạng thái `approved` khi đối chiếu với sổ quyết định ở 60.
