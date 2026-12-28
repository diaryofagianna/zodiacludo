# ADR-0038 · ngưỡng tỷ lệ thắng của bot `smart`

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

12 định nghĩa hai mức bot có thật: `casual` và `smart`. không có ngưỡng đo thì không ai nói được "mức khó có nghĩa" là bao nhiêu, và cũng không phát hiện được lúc cân bằng bị lệch sau khi sửa trọng số.

bàn 4 người, nên bot chơi ngẫu nhiên thì mỗi ghế thắng 25% số ván. một `smart` chỉ hơn `casual` ở chỗ chấm điểm nước đi, không được nhìn trước xúc xắc.

## quyết định

đo bằng `test-sim-002`: **1000 ván 4 người, 1 ghế `smart` và 3 ghế `casual`**, cùng bộ seed ghi lại được, ghế `smart` luân phiên 250 ván mỗi vị trí để triệt tiêu lợi thế đi trước.

ngưỡng: tỷ lệ thắng của ghế `smart` phải nằm trong **35% đến 55%**.

- **35% là sàn**: cao hơn mức ngẫu nhiên 7,3 độ lệch chuẩn; nếu bot thật sự chỉ 25% thì xác suất đạt 350 ván là 1,2 × 10⁻¹². một bot 30% trượt ngưỡng 99,96% số lần chạy, nên sàn này phân biệt được thật.
- **55% là trần**: giữ cho ba ghế còn lại 45% cơ hội thắng. một bot 45% gần như không bao giờ chạm trần (1,5 × 10⁻¹⁰).
- **mục tiêu hiện thực là 40%**, vì bot đúng bằng 35% chỉ qua ngưỡng 51% số lần chạy; đặt mục tiêu 40% thì xác suất qua là 99,95%.
- 1000 ván cho độ chính xác khoảng ±3 điểm phần trăm ở mức 35%.

ngoài ngưỡng thì **sửa trọng số heuristic, không sửa ngưỡng**. muốn đổi ngưỡng phải có adr mới.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| đo 1 đấu 1 | rẻ, dễ hiểu | không phản ánh bàn 4 người, nơi bot phải cạnh tranh ba đối thủ |
| đo bằng cảm nhận người chơi | đúng trải nghiệm | không lặp lại được, không chặn được release |
| ngưỡng 50% | nghe "thắng một nửa" | ở bàn 4 người là bất khả thi nếu bot không được nhìn trước |
| 35-55% kèm mục tiêu 40% | đo được, có cơ sở thống kê, giữ công bằng | tốn 1000 ván mỗi lần đổi trọng số |

## hệ quả

- `test-sim-002` chạy trong ci đêm, không chạy mỗi commit.
- seed của cả bộ 1000 ván cố định và ghi vào báo cáo, để lần sau so sánh được.
- đổi heuristic mà kết quả rơi khỏi dải thì chặn merge.
- chỉ số này đo bot đấu bot; độ khó cảm nhận với người thử tay ở 41, mục kiểm sau phát hành, pc-001.
- DIA-190 / [adr-0051](ADR-0051-finished-win-band-one-die.md): bổ sung kiểm dải trên nhóm ván tự kết thúc (`finished.smartWinPct`) — hai xúc xắc 35–55%, một xúc xắc dải riêng 30–55%; dải tổng 35–55% ở trên giữ nguyên.

liên kết: 12; 50; test-sim-002; adr-0051; q-008.
