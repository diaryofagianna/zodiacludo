# ADR-0048 · nới ngân sách draw call mỗi khung từ ≤ 80 lên ≤ 160

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-25 | diaryofagianna | — |

## bối cảnh

`req-cli-006` (docs/22) đặt ngân sách draw call mỗi khung ≤ 80. Khi dựng cảnh 3d thật với 16 quân GLB, `risk-013` ghi nhận cảnh vượt ngân sách đó: riêng 16 quân đã 80–160 draw call trước khi instancing. Sau khi dùng `createSeatInstancer` (~28–33 draw call cho quân), gộp mesh tĩnh bàn cờ theo material (106→38) và atlas mặt xúc xắc (16→6), `pc-002` run4 ngày 2026-12-23 đo trên hai thiết bị thật build `e916af6730a9` (iPhone 17 Pro Max, Safari) và `aabe6853075f` (Samsung Galaxy S10+ Android 12, Chrome): `drawCallsMax = 109` trên cả hai, `fpsAvg60s` 59,99 và 59,88. Tức cảnh đạt fps nhưng vẫn vượt 80; muốn giữ 80 phải cắt thêm chi tiết bàn/xúc xắc mà không có lợi ích fps đo được.

docs/22, docs/41, docs/50 và `src/perf/devicePerf.ts` đã dùng ngưỡng ≤ 160 từ 2026-12-23/24 nhưng chưa có ADR ghi lại thay đổi hợp đồng `req-cli-006`.

## quyết định

1. Ngân sách draw call mỗi khung của cảnh là **≤ 160**, đo bằng `renderer.info.render.calls`, lấy giá trị lớn nhất trong cửa sổ 60 giây (`drawCallsMax`) — thay cho ≤ 80 cũ.
2. Phạm vi: mọi cảnh 3d của ván chơi (bàn, 16 quân GLB đủ 16/16, xúc xắc, hiệu ứng) ở mức chất lượng `cao`, trên hai thiết bị tham chiếu của `pc-002` (docs/41): iPhone 17 Pro Max (Safari, ≥ 60 fps) và điện thoại tầm thấp Samsung Galaxy S10+ (Android 12, Chrome, ≥ 30 fps). Mức chất lượng thấp hơn chỉ giảm tải nên cùng ngân sách.
3. Giữ nguyên ngân sách tam giác ≤ 150k (`trianglesAvg`, DIA-168) và các ngưỡng fps của `pc-002`; không nới thêm.
4. Cổng đo: `devicePerf.snapshot()` trả `thresholds.drawCallsMax = 160` và `pass.drawCallsWithin160`; `scripts/check-perf-snapshots.mjs` (`npm run check:perf-snapshots`) đọc `reports/pc-002-*.json` và fail khi `drawCallsMax > 160`, `trianglesAvg > 150000` hoặc fps dưới sàn; `test-perf-002` giữ các kiểm đơn vị cho ngưỡng.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| nới ngân sách lên 160 (chọn) | khớp số đo thật 109 max, còn 51 draw call dự phòng; không phải cắt thêm chi tiết cảnh; fps hai máy tham chiếu vẫn đạt | nới hợp đồng `req-cli-006` so với bản đặc tả đầu |
| giữ 80 | không phải sửa hợp đồng | 109 > 80: phải bỏ bớt mesh/atlas hoặc tách thêm draw call ảo; không có bằng chứng fps tăng tương ứng |
| ngân sách riêng theo thiết bị | sát từng máy | cùng một cảnh, cùng số draw call; thêm nhánh cấu hình và test mà không đổi kết quả |
| bỏ ngân sách draw call | đơn giản | mất cảnh báo hồi quy khi thêm mesh/hiệu ứng; `risk-013`/`risk-014` đã cho thấy draw call có thể vọt lên 800+ |

## hệ quả

- `req-cli-006` trong docs/22 là draw call ≤ 160, tam giác ≤ 150k, fps theo `pc-002`; docs/41 `pc-002` và docs/50 `test-perf-002` giữ cùng con số.
- Số đo chốt: 109 draw call max trên cả iPhone 17 Pro Max và Samsung Galaxy S10+ (run4, `reports/pc-002-*-2026-12-23-run4.json`); vượt 160 thì mở risk mới ở docs/61, không sửa ngưỡng tại chỗ.
- Ngân sách tam giác ≤ 150k vẫn đang chờ đo lại sau khi giảm tam giác GLB/bàn cờ (DIA-168); snapshot run4 cũ ghi 294.608 tam giác nên `check:perf-snapshots` chưa xanh cho tới khi có snapshot mới.
- ADR-0037 (GLB + instancing) là tiền đề kỹ thuật; ADR này chỉ chốt ngân sách.

liên kết: 22 §ngân sách hiệu năng; 41 pc-002; 50 test-perf-002; 61 risk-013; req-cli-006; test-perf-002; adr-0037.
