# ADR-0006 · mô hình danh tính và fair play

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

v1.1 mở phòng online nhưng chưa có tài khoản. người chơi vẫn cần một danh tính đủ để: giữ chỗ khi rớt mạng, không cho người khác chiếm chỗ, và không cho người chơi sửa kết quả ván. v1.2 thêm tài khoản và bảng xếp hạng, nên danh tính v1.1 phải nâng cấp được, không phải làm lại.

ràng buộc:

- không thu dữ liệu cá nhân ở v1.1 nếu chưa cần; càng ít càng dễ tuân thủ.
- mã phòng chia sẻ qua tin nhắn, nên phải khó đoán nhưng dễ đọc và dễ gõ.
- client là trình duyệt, không có phần cứng tin cậy; mọi kiểm tra phải nằm ở server.
- xúc xắc và nước đi hợp lệ do server quyết định; client chỉ gửi ý định.

ràng buộc liên quan: 30 (message), 31 (join, reconnect, giữ chỗ), 33 (tài khoản), 40 (mối đe dọa), risk-001 ở 61.

## quyết định

chưa chốt. đề xuất:

- v1.1: token phiên ẩn danh do server cấp khi tạo hoặc join phòng, lưu trong localstorage, dùng để nối lại và giữ chỗ. không email, không mật khẩu.
- v1.2: nâng token đó thành tài khoản bằng cách liên kết thêm thông tin đăng nhập; lịch sử ván giữ nguyên.
- fair play: server chạy engine (11) để kiểm mọi command, sinh seed và xúc xắc, từ chối message sai sequence hoặc trùng khóa.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| token phiên ẩn danh, nâng cấp sau | không thu dữ liệu cá nhân sớm, đơn giản | mất token là mất chỗ, phải vào lại |
| tài khoản ngay từ v1.1 | danh tính bền | kéo theo đăng ký, quên mật khẩu, dữ liệu cá nhân sớm hơn gate |
| đăng nhập qua bên thứ ba | không phải quản mật khẩu | thêm nhà cung cấp, thêm dữ liệu cá nhân |
| để client tự sinh danh tính | không cần server | ai cũng giả được, không giữ chỗ được |

## hệ quả

- 40 mô tả mối đe dọa, rate limit, kiểm tra origin và cách xử lý sự cố.
- 31 dùng token phiên để giữ chỗ và trả quyền khi người chơi quay lại.
- 33 lưu tài khoản v1.2 và cách liên kết với lịch sử ván.
- 30 có message xác thực phiên và mã lỗi khi token sai hoặc hết hạn.
- xem lại nếu người chơi mất token quá thường xuyên, hoặc nếu cần chống nhiều tài khoản một người.

chốt trạng thái `approved` khi đối chiếu với sổ quyết định ở 60.
