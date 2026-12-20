# ADR-0005 · lưu trữ dữ liệu bền vững

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

v1.2 cần lưu ván đã kết thúc để xem lại, tài khoản, và bảng xếp hạng. trước đó, state phòng chỉ sống trong durable object và mất khi phòng hết hạn. dữ liệu cần truy vấn theo người chơi và theo thời gian, nên không chỉ là ghi rồi đọc theo khóa.

ràng buộc:

- ván phải dựng lại được từ dữ liệu đã lưu: seed và danh sách command theo 11, không cần lưu toàn bộ state qua từng bước.
- dữ liệu cá nhân phải xoá được theo yêu cầu, nên phải biết nó nằm ở đâu (xem 40).
- chi phí phải dự đoán được khi số ván tăng.
- migration schema phải chạy được mà không dừng dịch vụ.

ràng buộc liên quan: 11 (event log), 32 (nơi phòng chạy), 40 (dữ liệu cá nhân), 41 (chi phí, deploy migration).

## quyết định

chưa chốt. đề xuất d1 cho dữ liệu quan hệ: ván, người chơi trong ván, tài khoản, điểm xếp hạng; archive ván lưu dạng bản ghi có seed và danh sách command đã nén. nếu một ván vượt ngưỡng kích thước đặt ở 33 thì chuyển phần thân sang object storage và giữ d1 chỉ bản ghi chỉ mục.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| d1 cho tất cả | sql, truy vấn được, cùng nhà cung cấp | giới hạn kích thước bản ghi, chi phí theo truy vấn |
| d1 cho chỉ mục + object storage cho thân ván | rẻ khi ván lớn | thêm một dịch vụ, hai nơi phải đồng bộ |
| kv cho mọi thứ | đọc nhanh theo khóa | không truy vấn theo người chơi hay thời gian |
| cơ sở dữ liệu bên ngoài cloudflare | quen thuộc | thêm nhà cung cấp, độ trễ, cấu hình mạng |

## hệ quả

- 33 định nghĩa schema, migration, retention và định dạng archive.
- 40 xác định dữ liệu nào là cá nhân và cách xoá.
- 41 có bước deploy migration và rollback.
- xem lại nếu truy vấn bảng xếp hạng vượt hạn mức d1 hoặc chi phí tăng nhanh hơn dự kiến.

chốt trạng thái `approved` khi đối chiếu với sổ quyết định ở 60.
