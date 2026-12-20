# ADR-0004 · một durable object cho mỗi phòng

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

mỗi phòng là một ván đang chạy: command phải được xử lý tuần tự, state phải nằm một chỗ, và hạn lượt phải có bộ hẹn giờ. cloudflare workers không giữ state giữa các request, nên cần một đơn vị có state.

ràng buộc:

- không vận hành server, chỉ dùng nền tảng có sẵn.
- phòng nhàn rỗi không được tốn tiền: người chơi mở phòng rồi bỏ đi là chuyện thường.
- hạn lượt và giữ chỗ khi rớt mạng cần hẹn giờ phía server.
- số phòng đồng thời lúc cao điểm chưa biết, nên thiết kế phải co giãn theo phòng chứ không theo người.

ràng buộc liên quan: 31 (vòng đời phòng), 32 (hạ tầng), 41 (chi phí), risk-001 ở 61.

## quyết định

chưa chốt. đề xuất một durable object cho mỗi phòng, id suy ra từ mã phòng; state ván giữ trong bộ nhớ đối tượng, ghi bền khi cần; dùng alarm cho hạn lượt, giữ chỗ và hết hạn phòng; cho phép hibernation khi phòng không có kết nối.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| một durable object mỗi phòng | tuần tự tự nhiên, alarm theo phòng, hibernation | nhiều đối tượng nhỏ, chi phí theo số phòng |
| một durable object chứa nhiều phòng | ít đối tượng hơn | mất tuần tự giữa các phòng, một phòng lỗi kéo theo phòng khác |
| worker không state + d1 làm khóa | không cần durable object | khóa phân tán phức tạp, độ trễ cao, khó hẹn giờ |
| phụ thuộc dịch vụ realtime bên thứ ba | nhanh lúc đầu | thêm nhà cung cấp, khó kiểm soát dữ liệu và chi phí |

## hệ quả

- 32 mô tả router, ánh xạ mã phòng sang id đối tượng, vòng đời hibernation và alarm.
- 31 quy định alarm nào ứng với trạng thái phòng nào.
- 41 theo dõi số phòng đang mở và cảnh báo chi phí.
- xem lại nếu chi phí mỗi phòng vượt ngưỡng, hoặc nếu cần nhiều phòng trên một đối tượng để giảm số lượng.

chốt trạng thái `approved` khi đối chiếu với sổ quyết định ở 60.
