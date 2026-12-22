# ADR-0008 · điểm bảng xếp hạng

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

01 §6.3 chốt điều kiện một ván được tính điểm nhưng không nói điểm tính thế nào. 10 §9.4 định nghĩa `progresspoints` cho việc xếp hạng **trong một ván**, và bản luật cũ có một dòng "forfeit xếp cuối + trừ elo" chưa từng được phát biểu thành yêu cầu. q-007 ở 61 đang treo đúng câu này.

ràng buộc:

- không có tài khoản ở v1.1; bảng xếp hạng chỉ mở ở v1.2, khi đã có tài khoản liên kết.
- ván có ghế `native-bot` không được tính điểm (01 §6.3), nên điểm chỉ đến từ ván 2–4 người thật.
- ghế `forfeited` xếp cuối trong ván; người bỏ ván không được lợi.
- không có mùa, không có giải đấu, không có phần thưởng trả phí (01 §9).
- dữ liệu phải tính lại được từ `matchended` đã lưu, không cần bảng riêng phức tạp.

ràng buộc liên quan: 01 §6.3, 10 §9.3–9.4, 33 (lưu bảng), 40 (chống gian lận).

## quyết định

chốt (đối chiếu `q-007` đã đóng ở `61`, và thống nhất ngưỡng/giới hạn với `33`, `40`, `32` ngày 2026-12-22):

- điểm của một ván = điểm theo thứ hạng: hạng 1 được 3, hạng 2 được 2, hạng 3 được 1, hạng 4 được 0; ghế nhóm b (`forfeited`) luôn 0 điểm.
- `progresspoints` **không** phải đơn vị điểm của bảng xếp hạng; nó chỉ phá đồng hạng trong một ván.
- không dùng elo, không dùng hệ số đối thủ, không trừ điểm khi thua: bảng xếp hạng là tổng điểm cộng dồn.
- xếp hạng = tổng điểm; đồng điểm thì so số ván thắng, rồi số ván đã tính điểm.
- chỉ hiển thị người chơi có tối thiểu **10 ván đủ điều kiện** (ngưỡng duy nhất cho cả cổng chống cày điểm lẫn hiển thị bảng, để bảng không bị nhiễu bởi một ván may; `33` §chống cày điểm và `40` dùng cùng số này); truy vấn `LIMIT 100` (`32`, worker `GET /api/leaderboard`).
- mọi con số tính lại được từ danh sách `matchended` đã lưu; không có bảng điểm ghi tay.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| điểm theo thứ hạng, cộng dồn | đơn giản, tính lại được từ `matchended`, không cần lịch sử đối thủ | người chơi nhiều ván luôn cao hơn người chơi giỏi ít ván |
| elo | so được trình độ giữa người chơi | cần hệ số, cần lịch sử cặp đấu, khó giải thích, dễ sai khi có bot và forfeit |
| glicko hoặc trueSkill | mô hình chặt hơn elo | phức tạp hơn nữa, không cần cho quy mô này |
| tổng `progresspoints` qua các ván | tận dụng số đã có trong `matchended` | thưởng cho ván dài và cho người về nhì nhiều, không phản ánh thắng thua |
| chỉ đếm số ván thắng | dễ hiểu nhất | bỏ mất thông tin về thứ hạng 2–4, khuyến khích bỏ ván khi sắp thua |

## hệ quả

- 33 lưu bảng điểm dẫn xuất: `account_id`, `points`, `games`, `wins`, cập nhật khi có `matchended` đủ điều kiện.
- thay cột `rating` và `rating_delta` mà bản backend nháp đề xuất: không có elo, nên `match_players` giữ `points_earned`.
- 01 §6.3 trỏ về ADR này thay vì tự định nghĩa điểm.
- 40 kiểm tra điều kiện tính điểm phía server; client không gửi điểm.
- 10 không đổi: `progresspoints` giữ nguyên vai trò phá đồng hạng trong ván.
- xem lại nếu người chơi phàn nàn vì "chơi nhiều hơn = hạng cao hơn"; lúc đó cân nhắc điểm trung bình mỗi ván thay vì tổng điểm, và đó là một ADR mới.

trạng thái `approved` đã đối chiếu với sổ quyết định ở `60` (`q-007`); ngày 2026-12-22 bỏ cụm "chưa chốt. đề xuất:" và thống nhất ngưỡng 10 ván / `LIMIT 100` với `32`, `33`, `40`.
