# 12 · bot ai

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 10, 11 | adr-0002, adr-0049 | 2026-12-25 |

> mục đích: định nghĩa cách bot chọn nước đi, ở các mức khó khác nhau.
> ngoài phạm vi: luật (xem 10) và engine (xem 11).

## vai trò của bot

bot chơi offline (v1.0) để người chơi đấu một mình; bot thay người (v1.1) tiếp quản khi người chơi rớt mạng quá thời gian giữ chỗ. cùng một bộ heuristic, khác ở nguồn kích hoạt, mức khó mặc định và việc trả quyền lại.

## mức độ khó

| mức | mã | chiến lược | dùng khi |
| --- | --- | --- | --- |
| dễ | `casual` | xếp hạng nước hợp lệ theo danh sách ưu tiên, chọn ngẫu nhiên trong nhóm cao nhất | ghế bot cấu hình mặc định; bot tiếp quản khi hết giờ, mất kết nối hoặc người chơi rời |
| khó | `smart` | chấm điểm từng nước, chọn nước điểm cao nhất | ghế bot do chủ phòng đặt mức `smart` |

chỉ có hai mức. tên mức là identifier, không dịch; nhãn hiển thị ở 20.

## heuristic chọn nước

### casual

xếp hạng nước đi hợp lệ theo thứ tự ưu tiên, rồi chọn ngẫu nhiên trong nhóm cao nhất:

1. ăn quân đối thủ.
2. vào đúng nấc đích được giao.
3. vào đường đích (chưa tới nấc đích).
4. xuất quân.
5. tiến xa hơn (nhiều bước hơn).
6. nếu vẫn bằng: ngẫu nhiên.

với hai xúc xắc, xếp hạng **chuỗi** theo `rank` cao nhất trong chuỗi, rồi chọn ngẫu nhiên trong nhóm chuỗi cao nhất.

### smart

chấm điểm từng nước đi:

| thành phần | điểm |
| --- | --- |
| ăn một quân đối thủ | +100 |
| vào đúng nấc đích | +40 |
| vào đường đích | +25 |
| xuất quân | +20 |
| mỗi bước tiến | +5 |
| đáp xuống ô có nguy cơ bị ăn trong lượt kế tiếp | `−30 × p(cell)` |
| nước đi làm một quân khác của mình bị chặn | −15 |

- "nguy cơ bị ăn" là xác suất một quân đối thủ đáp đúng ô đó (hoặc xuất quân đè lên ô xuất phát của đối thủ) trong lượt kế tiếp, xét theo đường đi không bị chặn:

```
p(cell) = 1 − ∏_{đối thủ o} (1 − #kết_quả_ăn(o, cell) / tổng_kết_quả)
  1 xúc xắc: 6 kết quả
  2 xúc xắc: 36 kết quả (xét từng viên, tổng hai viên và điều kiện xuất quân 1/6/đôi)
```

điểm nguy cơ trong `src/game/bot.ts` (`computeCaptureProbability`) là `−30 × p(cell)`. đây là heuristic, không phải xác suất chính xác toàn cục: nó bỏ qua thứ tự lượt và chặn động.
- nếu nhiều nước bằng điểm, chọn ngẫu nhiên.
- chế độ hai xúc xắc: chấm điểm trên tập chuỗi hợp lệ đã lọc theo ràng buộc cực đại ở 10, chọn chuỗi tổng điểm cao nhất.

bảng trọng số là chuẩn duy nhất; 10 giữ luật, tài liệu này giữ cách chọn.

## ràng buộc

- cùng một hàm luật sinh nước đi cho người chơi, bot và server. **must not** có ba bộ luật riêng.
- bot online dùng mức chủ phòng chọn. bot tiếp quản do hết giờ, mất kết nối hoặc rời trận luôn dùng `casual`.
- trên worker, một alarm chạy trọn lượt bot: gọi `chooseBotChain` **một lần** rồi áp toàn bộ bước còn hợp lệ của chuỗi (tối đa `BOT_MAX_STEPS_PER_ALARM = 8`), dừng khi đổi phase; cùng lựa chọn với bản cục bộ trên cùng state (DIA-185).
- mỗi hành động bot có độ trễ 600–900 ms; tắt được khi chạy mô phỏng.

## auto-move khi hết giờ

khi hết giờ hoặc người chơi ngắt kết nối quá thời gian giữ chỗ, server đi thay bằng `casual`:

1. nếu phase là `awaiting_roll`: server tự đổ.
2. nếu phase là `awaiting_move`: chọn theo `casual` trên các nước hợp lệ.
3. auto-move **must** dùng cùng hàm sinh nước đi với người chơi thật, không có nhánh code riêng.

bản luật cũ mô tả một comparator riêng cho auto-move (captures, finishes, deploy, progressgain, pieceid). comparator đó bị bỏ: nó tạo bộ luật thứ hai và mâu thuẫn với `casual`. tính tất định đến từ seed, không từ comparator.

## giao diện với engine

bot là hàm thuần: nhận state, mức khó và seed, trả về một command. bot không đọc rng trực tiếp, không đọc đồng hồ hệ thống, không sửa state.

ở biến thể cục bộ (`src/game/bot.ts`), `chooseBotMove(state, level, rng?)` không dùng `Math.random`: khi không truyền `rng`, tie-break được rút xác định bằng `pcg32` + rejection sampling suy từ `state.rng` (cùng nguồn hạt giống với xúc xắc).

## tính lặp lại và kiểm thử

cùng seed và mức khó phải cho cùng ván; xem 50 cho simulation hàng loạt. ngưỡng 35-55% ở bảng trên là điều kiện chặn merge khi đổi trọng số.

- mọi lựa chọn ngẫu nhiên của bot lấy từ rng được tiêm, cùng nguồn với xúc xắc.
- bot không đọc `Math.random`, không đọc đồng hồ hệ thống, không phụ thuộc thứ tự duyệt của object.
- test lặp lại: chạy cùng seed hai lần, so từng command.

## đo chất lượng

| chỉ số | ngưỡng | cách đo |
| --- | --- | --- |
| tỷ lệ thắng giữa các mức | 35% đến 55%, mục tiêu 40% (adr-0038) trên tỷ lệ tổng; nhóm tự kết thúc (`finished.smartWinPct`): hai xúc xắc 35–55%, một xúc xắc 30–55% (adr-0051) | 1000 ván 4 người (1 `smart`, 3 `casual`), seed cố định, ghế `smart` luân phiên 250 ván mỗi vị trí |
| thời gian chọn nước | ≤ 5 ms mỗi nước trên thiết bị tầm trung, không tính độ trễ 600–900 ms | đo p95 `chooseBotChain` bằng `performance.now()` trong simulation (`test-sim-003`, cổng chặn hồi quy cho bot main thread adr-0049; số đo node/runner ghi trong JSON `reports/sim-latest.json`) |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | điền hai mức `casual`/`smart`, bảng điểm, ràng buộc một hàm luật, auto-move dùng `casual`, bỏ comparator riêng của bản cũ | openhands |
| 2026-12-20 | thêm cách xếp hạng chuỗi cho `casual` và công thức xấp xỉ `p(cell)` cho `smart` | openhands |
| 2026-12-20 | chốt ngưỡng đo độ khó theo adr-0038: 35-55%, mục tiêu 40% | openhands |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-25 | DIA-72: nêu rõ cổng đo p95 chọn nước `test-sim-003` và gắn adr-0049 (bot chạy main thread dựa trên ngân sách ≤ 5 ms) | diaryofagianna |
| 2026-12-27 | DIA-185: worker chạy trọn lượt bot trong một alarm bằng `chooseBotChain` một lần, áp toàn bộ bước còn hợp lệ (tối đa `BOT_MAX_STEPS_PER_ALARM = 8`) và dừng khi đổi phase | diaryofagianna |
| 2026-12-28 | DIA-190 / adr-0051: thêm dải trên `finished.smartWinPct` — hai xúc xắc 35–55%, một xúc xắc 30–55%; giữ dải tổng 35–55% (adr-0038) | diaryofagianna |
