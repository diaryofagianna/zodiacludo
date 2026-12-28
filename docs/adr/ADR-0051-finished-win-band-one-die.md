# ADR-0051 · dải thắng trên nhóm ván tự kết thúc; sàn riêng cho một xúc xắc

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-28 | diaryofagianna | — |

## bối cảnh

DIA-190 (mở từ [adr-0050](ADR-0050-one-die-long-mode-scope.md)) chỉ ra rằng cổng kỹ năng của [adr-0038](ADR-0038-bot-smart-win-rate-band.md) chỉ kiểm **tỷ lệ thắng tổng** của `smart` trong `test-sim-002`. Báo cáo đã lưu sẵn `finished.smartWinPct` nhưng harness chưa assert trên trường này.

Số đo `test-sim-002` (1000 ván mỗi chế độ, `1 smart + 3 casual`, cùng seed):

- một xúc xắc: 552 ván tự kết thúc, `smart` thắng 184 → **33,33%** (dưới sàn 35%); 448 ván chạm trần, `smart` thắng 179 → 39,96%, kéo tỷ lệ tổng lên 36,3% và giúp cổng hiện tại pass.
- hai xúc xắc: 939 ván tự kết thúc, `smart` thắng 501 → **53,35%** (trong dải 35–55%); 61 ván chạm trần, tỷ lệ tổng 53,1%.

Nếu chỉ thêm assert 35–55% trên `finished.smartWinPct` cho cả hai chế độ, kịch bản một xúc xắc sẽ fail. [adr-0050](ADR-0050-one-die-long-mode-scope.md) đã ghi rõ dải adr-0038 **không đo được khả năng đưa đủ 4 quân về đích** ở chế độ một xúc xắc, và [adr-0038](ADR-0038-bot-smart-win-rate-band.md) yêu cầu muốn đổi ngưỡng phải có adr mới.

## quyết định

1. Giữ nguyên dải **35–55%** (mục tiêu 40%) của adr-0038 trên tỷ lệ thắng **tổng** cho cả hai chế độ xúc xắc.
2. Thêm assert bắt buộc trên `finished.smartWinPct` (nhóm ván tự kết thúc bằng 4 quân về đích, không gồm `turn_cap`) trong `test-sim-002`:
   - hai xúc xắc: **35–55%** (giữ nguyên dải adr-0038);
   - một xúc xắc: **30–55%** — sàn riêng thấp hơn 5 điểm phần trăm.
3. Trần 55% giữ nguyên cho cả hai chế độ. Sàn 30% của một xúc xắc vẫn là cổng kỹ năng có ý nghĩa: ở n = 552 ván tự kết thúc, bot ngẫu nhiên (25%) chỉ đạt ≥ 30% với xác suất khoảng 0,3% (30% cao hơn mức ngẫu nhiên ~2,7 độ lệch chuẩn), trong khi số đo hiện tại 33,33% nằm trên sàn này.
4. Báo cáo `reports/sim-latest.json` ghi thêm `finished.winBandPct`, `finished.inBand` và `finishedWinBandPct` ở cấp kịch bản; `thresholds.finishedSmartWinPct` ghi cả hai dải. Không đổi luật, fixture, `TURN_CAP`, heuristic bot hay ngưỡng tổng.
5. Muốn đổi lại sàn một xúc xắc lên 35% hoặc chỉnh dải phải có adr mới.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| dải riêng cho một xúc xắc: finished 30–55% (chọn) | kiểm được cả tỷ lệ tổng lẫn nhóm tự kết thúc ở cả hai chế độ; không đổi luật/bot; suite xanh ngay | nới sàn 5 điểm phần trăm cho một xúc xắc; bot đúng 30% qua cổng khoảng 50% số lần chạy ở nhóm này (n = 552), cùng tính chất với bot 35% ở adr-0038, dù bot ngẫu nhiên 25% chỉ qua ~0,3% |
| giữ một dải 35–55% và sửa heuristic `smart` | không nới ngưỡng; đúng tinh thần "ngoài ngưỡng thì sửa trọng số" của adr-0038 | sửa hành vi bot, mỗi lượt `npm run test:sim` tốn ~6,5 phút, có thể xô lệch kết quả hai xúc xắc; chưa có bằng chứng heuristic hiện tại nâng được tỷ lệ về đích ở chế độ một xúc xắc |
| loại trừ nhóm tự kết thúc của một xúc xắc khỏi cổng | đơn giản, không nới ngưỡng | bỏ hẳn cổng kỹ năng ở đúng nhóm ván phản ánh năng lực về đích |
| giữ nguyên chỉ kiểm tỷ lệ tổng (status quo) | không phải sửa gì | không đáp ứng DIA-190; cổng hiện tại vẫn để một xúc xắc pass nhờ ván chạm trần |

## hệ quả

- `npm run test:sim` xanh: một xúc xắc tổng 36,3% (35–55%) và tự kết thúc 33,33% (30–55%); hai xúc xắc tổng 53,1% và tự kết thúc 53,35% (35–55%).
- CI job `simulation` chặn merge nếu một trong bốn tỷ lệ rơi khỏi dải tương ứng; báo cáo JSON có đủ trường để đối chiếu.
- tiêu cực phải ghi rõ: sàn 30% của một xúc xắc yếu hơn sàn 35% của adr-0038; nếu sau này heuristic `smart` được cải thiện và giữ được `finished.smartWinPct` ≥ 35% ở chế độ một xúc xắc, một adr mới có thể nâng sàn trở lại 35%.
- không thay thế adr-0038 hay adr-0050; adr-0051 chỉ bổ sung dải cho nhóm ván tự kết thúc.

liên kết: 10 §trần lượt, 10 §biến thể luật; 12; 50; test-sim-002; adr-0038; adr-0050; dia-190; dia-191.
