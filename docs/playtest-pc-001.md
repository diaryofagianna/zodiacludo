# pc-001 · độ khó cảm nhận của bot `smart` với người chơi thật

| trạng thái | mốc | ngưỡng | người |
| --- | --- | --- | --- |
| chưa chạy | trong 4 tuần sau v1.0 | ≥ 60% phiếu chọn "vừa" hoặc "khó" | diaryofagianna |

> mục đích: dải 35–55% ở [adr-0038](adr/ADR-0038-bot-smart-win-rate-band.md) chỉ đo `smart` đấu `casual`, không chứng minh được cảm nhận của người cầm chuột/chạm màn hình. pc-001 lấy ý kiến trực tiếp của 10 người ngoài nhóm phát triển. định nghĩa và ngưỡng gốc nằm ở [41 §kiểm sau phát hành](41-operations-delivery.md).

## mẫu và thiết lập

- **10 người ngoài nhóm** (không tham gia viết code, không đọc `docs/12-bot-ai.md` hay bảng điểm `smart` trước khi chấm), đánh số `P01`–`P10`; không thu tên, email hay tài khoản.
- **5 ván/người → 50 ván** tổng cộng. Mỗi ván: **2 ghế, 1 người + 1 bot `smart`**, chế độ **2 xúc xắc** (mặc định của bản phát hành), người chơi ngồi ghế **Đỏ** và được chọn làm **người đi trước** để không phải chờ bot mở màn.
- Không đổi mức bot, không bật trợ giúp, không xem nhật ký lượt hay thống kê trước khi chấm. Cho phép đổi ngôn ngữ `vi`/`en`/`ru` và chọn linh vật tuỳ thích.
- Mỗi người chấm **sau mỗi ván** đúng một nhãn: `dễ`, `vừa` hoặc `khó` — cảm nhận cá nhân, không đối chiếu với kết quả thắng/thua của bot. Sau 5 ván, thêm **một đánh giá chung** cũng theo ba nhãn.
- **cẩn thận nhãn trùng tên:** trong giao diện tiếng Việt, mức bot `smart` hiển thị đúng chữ **Khó**, trùng với một trong ba nhãn chấm (`dễ`/`vừa`/`khó`). Người điều phối chỉ nói "mức cao nhất của bot" thay vì đọc chữ "Khó", và nhắc người thử rằng nhãn chấm là cảm nhận của họ, không phải tên mức bot. Không suy nhãn chấm từ việc đã chọn mức nào.

## cách chạy

1. mở demo chính thức https://diaryofagianna.github.io/zodiacludo/ trên trình duyệt của người thử (không cần tài khoản).
2. ở màn **chọn cách chơi** bấm **Đấu với AI** (en: *Play vs AI*, ru: *Игра с ИИ*) → màn **Thiết lập ván**, đặt đúng như sau:

   | mục | giá trị cần đặt | ghi chú |
   | --- | --- | --- |
   | **Số người chơi** | `2` | mặc định; 2 ghế là **Đỏ** và **Vàng** |
   | **Xúc xắc** | `2 viên` | mặc định |
   | **Độ khó của bot** | `Khó` | đây là mức `smart` trong code; màn này mặc định là `Dễ` (`casual`) nên **phải bấm đổi** — en: *Smart*, ru: *Сложно* |
   | **Bạn chơi màu** | `Đỏ` | mặc định |
   | **Người đi trước** | `Đỏ` | màn này mặc định là `Ngẫu nhiên`; **phải bấm chọn `Đỏ`**, nếu để nguyên thì khoảng một nửa số ván bot sẽ đi trước |

   rồi bấm **Bắt đầu** (en: *Start match*, ru: *Начать*).
3. chơi đủ 5 ván; sau mỗi ván ghi nhãn `dễ`/`vừa`/`khó` vào cột tương ứng của `Pxx` trong [`docs/playtest-pc-001-template.json`](playtest-pc-001-template.json). ghi chú ngắn tối đa một câu nếu có điểm bất tiện (ví dụ "bot bắt quân quá nhiều", "không hiểu vì sao bị mất lượt").
4. ghi đánh giá chung của người đó sau 5 ván vào `overallRating`. lặp lại tới đủ `P10`.
5. tổng hợp: đếm số phiếu `vừa` + `khó` trên **50 ván**, chia 50. ngưỡng đạt **≥ 60% (≥ 30/50)**. đồng thời báo cáo số người có `overallRating` là `vừa`/`khó` (tham chiếu, ≥ 6/10 để phát hiện lệch mẫu do 5 ván cùng một người không hoàn toàn độc lập). có thể dùng `npm run pc001:aggregate` (`scripts/pc-001-aggregate.mjs --in reports/pc-001-results.json --out reports/pc-001-results.json --block`): công cụ kiểm cấu trúc và ngưỡng cố định, điền `summary`, in sẵn khối `> pc-001 ...` để dán vào `41`, và **từ chối** tổng hợp khi còn ô `null`. nếu thu thập dạng bảng tính, dùng mẫu [`pc-001-ratings.csv`](pc-001-ratings.csv) rồi chuyển bằng `--from-csv`.
6. chép kết quả vào một khối `> pc-001 ...` ngay dưới mục *cách chạy pc-001* của `docs/41`, kèm đường dẫn file json kết quả và commit deploy. **không sửa ngưỡng tại chỗ**; nếu trượt thì mở risk mới ở `61` theo quy định của 41.

## bảng thu thập

| mã | ván 1 | ván 2 | ván 3 | ván 4 | ván 5 | chung | ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P01 | | | | | | | |
| P02 | | | | | | | |
| P03 | | | | | | | |
| P04 | | | | | | | |
| P05 | | | | | | | |
| P06 | | | | | | | |
| P07 | | | | | | | |
| P08 | | | | | | | |
| P09 | | | | | | | |
| P10 | | | | | | | |

## quyền riêng tư

không đăng nhập, không lưu tên hay định danh thiết bị; file kết quả chỉ gồm mã `P01`–`P10`, nhãn chấm, ghi chú ngắn (nếu có) và ngày chạy. không đưa dữ liệu thô vào issue công khai nếu ghi chú có thể nhận dạng người thử.
