# ADR-0050 · một xúc xắc là biến thể ván dài; giữ trần 2000 và dải thắng bot

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-27 | diaryofagianna | — |

## bối cảnh

DIA-183 báo 44,8% ván một xúc xắc bốn ghế chạm trần 2000 lượt. Chạy lại `npm run test:sim` ngày 2026-12-27 ở HEAD `439362b` (`src/game/rules.ts`, `src/game/bot.ts` và harness không đổi so với `fed947a`, seed cố định nên số liệu tái hiện nguyên văn):

- `test-sim-002` một xúc xắc (1000 ván, `1 smart + 3 casual`): 448/1000 chạm trần (5 hoà), trung vị 1903 lượt gốc, p75 và p95 đều 2000, trung bình 292,04 lần bắt quân mỗi ván, 16,34% lượt bị chặn.
- `test-sim-002` hai xúc xắc: 61/1000 chạm trần, trung vị 1125 lượt, 8,02% lượt bị chặn.
- `test-sim-001` bốn bot `casual` một xúc xắc (200 ván): 99/200 chạm trần, trung vị 1990 — vậy nhịp dài là của luật, không phải do bot `smart`.
- cơ chế: [adr-0010](ADR-0010-board-52-cells-no-safe.md) không có ô an toàn và không cho đi xuyên, nên mỗi lần bị bắt đưa quân về chuồng, phải tung 1 hoặc 6 để xuất lại, thiệt khoảng 14,5 ô tiến độ cộng thời gian chờ; tiến độ ròng ở ván bốn ghế đo được trong DIA-141 chỉ ~0,23 ô/lượt.

[adr-0047](ADR-0047-default-two-dice.md) đã đổi mặc định sang hai xúc xắc đúng vì lý do này. Phần còn lại của vấn đề chỉ nằm ở biến thể một xúc xắc mà người chơi chọn tay.

Thời lượng thật còn dài hơn con số trong issue. Issue tính 1,5 s/lượt (nhịp bot) nên được ~50 phút. Với người thật, đồng hồ lượt mặc định 30 giây (10 §tổng quan ván chơi, chỉ online) cho trần tuyệt đối ~16,7 giờ; nhịp 5–10 s/lượt thì ván một xúc xắc chạm trần rơi vào khoảng 2,6–5,3 giờ.

## quyết định

giữ nguyên luật và mọi ngưỡng; công bố một xúc xắc là **biến thể ván dài** trong tài liệu và trong UI: `TURN_CAP` vẫn là 2000 cho mọi chế độ xúc xắc, dải thắng bot của [adr-0038](ADR-0038-bot-smart-win-rate-band.md) vẫn 35–55%, người chơi vẫn chọn được một xúc xắc ở cả năm điểm chọn — thẻ ở `SetupScreen` và nút gạt ở `ModeScreen`, `LocalSetupScreen`, `OnlineEntryScreen`, `LobbyScreen` — tất cả đều dùng nhãn `oneDiceLong`; hồ sơ trận đấu và dòng hiển thị của người không phải chủ phòng vẫn dùng nhãn ngắn.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| hạ `TURN_CAP` riêng cho một xúc xắc | ván ngắn hơn thật | tăng tỉ lệ ván do xếp hạng tại trần quyết định nên đi ngược nghiệm thu "dưới 10% chạm trần" của DIA-183; adr-0041 đo ở lượt 400 thì ghế dẫn đầu chỉ đoán đúng người về đích 38–53% |
| tăng `TURN_CAP` cho một xúc xắc | ít ván chạm trần hơn | adr-0041 đã cân nhắc trần 3000 (khoảng 85% ván một xúc xắc tự kết thúc) và từ chối vì ván quá dài với người thật |
| sửa luật để ván tự kết thúc sớm (ô an toàn, cho vượt) | ngắn hơn và tự kết thúc, vẫn giữ trần | đổi luật gốc, chạm adr-0010 và bất biến `inv-13`; cần một mô phỏng riêng chưa tồn tại |
| công bố biến thể ván dài (chọn) | không đổi luật, không đổi fixture, không đụng `test-sim-002`, người chơi biết trước thời lượng | không giảm 44,8%; phòng online một xúc xắc vẫn có thể giữ lâu |

## hệ quả

- tích cực: kỳ vọng của người chơi khớp hành vi thật, và việc chốt hướng không cần adr thay adr-0038 hay adr-0041.
- tiêu cực phải ghi rõ: trong kịch bản một xúc xắc, dải adr-0038 **không đo được khả năng đưa đủ 4 quân về đích**. Ở 552 ván tự kết thúc, smart chỉ thắng 33,33% — dưới sàn 35%; ở 448 ván chạm trần smart thắng 39,96%, và chính nhóm này kéo tỷ lệ chung lên 36,3%. Hai xúc xắc không méo: 53,35% nhóm tự kết thúc so với 53,1% tổng.
- chưa làm, có issue theo dõi DIA-190, cần adr mới nếu muốn áp dụng: kiểm dải 35–55% trên cả `finished.smartWinPct` (báo cáo `test-sim-002` đã lưu sẵn trường này) — hiện chỉ kiểm trên tỷ lệ tổng.
- chưa làm, có issue theo dõi DIA-191, cần trước khi sửa luật: đo tỷ lệ "ghế dẫn đầu ở lượt N thắng chung cuộc" cho N = 800/1200/1600, vì đây là dữ liệu còn thiếu để chọn trần nếu quay lại hướng sửa ngưỡng.
- `reports/sim-latest.json` nằm ngoài repo (`.gitignore` loại `reports/*`), nên số liệu dẫn ở đây lấy từ lần chạy lại nêu trong bối cảnh; muốn đối chiếu phải chạy `npm run test:sim` (toàn suite tốn khoảng 7,5 phút).

liên kết: 10 §tổng quan ván chơi, 10 §trần lượt, 10 §biến thể luật; req-dice-002; test-sim-001; test-sim-002; adr-0010; adr-0038; adr-0041; adr-0047; dia-190; dia-191.
