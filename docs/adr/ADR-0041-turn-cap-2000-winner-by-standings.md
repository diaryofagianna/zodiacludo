# ADR-0041 · trần 2000 lượt gốc; chạm trần thì ghế dẫn đầu xếp hạng thắng

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-21 | diaryofagianna | [adr-0019](ADR-0019-turn-cap-400.md) |

## bối cảnh

adr-0019 đặt trần 400 lượt gốc và coi ván chạm trần là hoà (`winner = null`). mô phỏng ngày 2026-12-21 (luật giữ nguyên) cho thấy trần đó gần như luôn bị chạm:

- `1 smart + 3 casual` (`test-sim-002`), 1 xúc xắc: 1000/1000 ván chạm 400; 2 xúc xắc: 992/1000. 4 bot `casual`: 150/150 ván chạm 400 ở cả hai chế độ.
- khi bỏ trần, ván cần trung vị khoảng 1.9k lượt gốc (1 xúc xắc) và 1.5k (2 xúc xắc) để có ghế về đích đủ 4 quân.
- hệ quả: gần như mọi ván kết thúc "hoà", tỷ lệ thắng trong hồ sơ người chơi gần bằng 0, và `test-sim-002` chỉ đo được ghế dẫn đầu chứ không đo được người thắng.

## quyết định

giữ nguyên luật di chuyển, bắt quân, xúc xắc và về đích. chỉ đổi điều kiện kết thúc do trần:

1. `TURN_CAP` tăng từ 400 lên **2000** lượt gốc (hằng số duy nhất trong `src/game/rules.ts`).
2. ván chạm trần vẫn kết thúc với `reason = turn_cap`, nhưng **ghế dẫn đầu thắng** (`turnCapWinner`): so số quân về đích, rồi `progressPoints`, đúng thứ tự của bảng xếp hạng (10 §9).
3. ghế bot **được so sánh** dù không có hạng trong bảng. nếu không, một người thật đấu ba bot sẽ luôn thắng khi chạm trần dù bot dẫn xa. bot thắng theo cách này được xử lý như bot về đích trước (`winner` là ghế bot, `humanwinnerseat = null` ở tầng server).
4. ghế người thật `forfeited` (nhóm b) không đủ điều kiện thắng.
5. đồng hạng ở đầu bảng (cùng số quân về đích và cùng `progressPoints`) thì không có người thắng (`winner = null`, hiển thị hoà).

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| giữ 400 và chỉ tính thắng theo xếp hạng | ván ngắn | gần như mọi ván do xếp hạng quyết định; ghế dẫn đầu ở lượt 400 chỉ đoán đúng người về đích khoảng 38–53% (mốc ngẫu nhiên 25%; 100 ván 4 `casual` mỗi chế độ) |
| trần 3000 | khoảng 85% ván 1 xúc xắc và 98% ván 2 xúc xắc tự kết thúc | ván rất dài với người thật |
| sửa luật (ô an toàn, cho vượt) | ván ngắn hơn và tự kết thúc | đổi luật gốc; chưa làm, có thể mô phỏng riêng sau |
| bot không được so sánh (chỉ xếp hạng người) | khớp bảng hiển thị | người thật duy nhất luôn thắng khi chạm trần |

## hệ quả

- mô phỏng sau thay đổi (1000 ván `1 smart + 3 casual` mỗi chế độ): 1 xúc xắc 552/1000 ván tự kết thúc, 448 do xếp hạng quyết định (5 hoà); 2 xúc xắc 939/1000 tự kết thúc, 61 do xếp hạng (1 hoà). tỷ lệ thắng của `smart` là 36,3% và 53,1%, cùng nằm trong dải adr-0038.
- ván dài hơn: trần tăng gấp 5, nên thời lượng ván của người thật có thể lên rất cao. nếu cần, giảm `TURN_CAP`; mọi chuỗi và test đều lấy từ hằng số này.
- `test:sim` chạy khoảng 2 phút thay vì vài chục giây.
- điều kiện tính điểm bảng xếp hạng (01 §6.3, mục 6) và `isRankedEligible` ở 32 đã được cập nhật cho khớp: ván chạm trần có người thắng (`winner !== null`) được tính điểm; chỉ ván chạm trần hoà (`winner === null`) bị loại.

liên kết: 10 §9; req-rule-017; test-unit-016; adr-0019; adr-0020; adr-0038.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-139: chuẩn hoá cột `thay thế` ở bảng đầu file theo chiều ADR mới → ADR bị thay thế (xem quy tắc `60`); trạng thái vòng đời không đổi | diaryofagianna |
