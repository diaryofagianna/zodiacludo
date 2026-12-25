# ADR-0039 · mỗi con giáp chỉ thuộc một ghế trong một ván

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

01 §5.2 đã ghi "trong phòng online, hai người **must not** chọn trùng con giáp: ai chọn trước giữ", và câu hỏi q-011 được mở ra vì cho rằng 01 cho phép trùng còn đặc tả client thì từ chối. đọc lại 01 thì câu hỏi đó sai tiền đề: 01 đã cấm trùng.

điều còn thiếu là quy định cho các chế độ khác, và cách nói rõ `classic` nằm ngoài quy tắc.

## quyết định

1. trong **mọi chế độ**, một con giáp chỉ thuộc một ghế trong một ván. ghế chọn trước giữ, ghế sau thấy con giáp đó bị khoá.
2. `classic` (ngựa đồ chơi mặc định) **không** bị khoá: nhiều ghế có thể cùng dùng, vì nó là skin mặc định chứ không phải một con giáp trong bộ sưu tập.
3. giao diện thực hiện bằng prop `disabledCharacters` của `CharacterSelector`, truyền vào tập con giáp các ghế khác đang giữ, trừ `classic`.
4. rời ghế hoặc đổi con giáp thì con giáp cũ được mở khoá ngay cho ghế khác.
5. quân trên bàn vẫn tô theo màu ghế (adr-0037), nên con giáp và màu ghế là hai lớp thông tin độc lập: con giáp nói "ai", màu nói "ghế nào".

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| cho trùng, phân biệt bằng màu ghế | tự do hơn cho người chơi | hai người cùng một con giáp thì hud và bảng xếp hạng khó đọc; 01 phải sửa |
| cấm trùng trong mọi chế độ | hud rõ, khớp 01, khớp giao diện đã có | 12 con giáp nên phòng 4 người không bao giờ thiếu lựa chọn |
| cấm trùng chỉ ở online | giữ 01 nguyên văn | luật khác nhau giữa các chế độ, dễ sinh lỗi |

## hệ quả

- `req-cli-004` mô tả hợp đồng 12 con giáp; thêm ràng buộc duy nhất theo ván.
- không cần thêm message online: do giữ `seatCharacters` và trả `character_taken` khi trùng (30, 31).
- người chơi mới vào phòng thấy ngay con giáp nào còn trống, không phải thử rồi bị từ chối.

liên kết: 01 §5.2; 20; 21; 31; req-cli-004; test-proto-015; q-011.
