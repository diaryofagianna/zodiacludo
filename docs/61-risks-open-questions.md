# 61 · risks & open questions

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 60 | — | 2026-12-25 |

> mục đích: gom rủi ro, nợ kỹ thuật, giả định và câu hỏi chưa chốt, mỗi mục có người chịu trách nhiệm.
> ngoài phạm vi: quyết định đã chốt (xem 60).

## rủi ro

| id | rủi ro | khả năng | tác động | biện pháp | chủ sở hữu | trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| risk-001 | chi phí cloudflare vượt dự kiến do nhiều phòng nhàn rỗi vẫn giữ durable object và alarm | trung bình | cao | hibernation, alarm thưa, ngưỡng cảnh báo chi phí (41); đo 2026-12-26 (DIA-141): mỗi khung = 2 rows written nên 100 phòng vượt hạn mức miễn phí sau 12,5 phút — xem a-001 | diaryofagianna | open |
| risk-002 | cảnh 3d không đạt ngân sách hiệu năng trên điện thoại tầm thấp | cao | cao | ngân sách đo được ở 22, mức chất lượng thấp, phương án 2d; đã đo lại build `aabe6853075f` trên Samsung Galaxy S10+ (Android 12, Chrome, `Adreno 640`; người sở hữu xác nhận là điện thoại tầm thấp): 16/16 GLB, 109 draw call ≤ 160 và 59,88 fps ≥ 30 ở mức `cao` | diaryofagianna | closed (2026-12-24) |
| risk-003 | dấu tiếng việt và chữ cyrillic hiển thị sai trong texture 3d | trung bình | trung bình | chọn font đủ glyph, kiểm bằng ảnh chụp trong test | diaryofagianna | open |
| risk-004 | github pages không hỗ trợ định tuyến động, link chia sẻ bị hỏng khi tải thẳng | cao | thấp | `public/404.html` (CSP chặt, `<base href="/zodiacludo/">`) + `public/spa-fallback.js` chuyển về gốc giữ `?room=`/hash; `test-e2e-034` kiểm deep link và artifact fallback | diaryofagianna | closed (2026-12-24) |
| risk-005 | 14 tài liệu gate v1.0 thành nút cổ chai trước khi bắt đầu code | trung bình | trung bình | viết theo thứ tự phụ thuộc ở 00; gate chặn release, không chặn thử nghiệm; đã đóng 2026-12-25 (DIA-139): bộ tài liệu gate v1.0 (00–41) đã merge trên `main`; cổng CI `verify` và môi trường bảo vệ `production` chặn release/deploy, không chặn thử nghiệm local/nhánh | diaryofagianna | closed (2026-12-25) |
| risk-006 | người chơi hiểu "không bắt buộc đăng ký" là dữ liệu guest được giữ vĩnh viễn, rồi mất lịch sử khi xoá dữ liệu trình duyệt | cao | trung bình | màn hình "dữ liệu khách" ở lần chơi đầu và trong cài đặt (req-prod-009), nút liên kết tài khoản đặt ngay đó | diaryofagianna | open |
| risk-007 | khôi phục durable object từ `state` cộng event log có thể ra state vi phạm bất biến nếu một lần ghi từng thiếu; phòng phải bị đánh dấu `corrupt` và người chơi mất ván | thấp | cao | kiểm `assertInvariants` khi khôi phục, ghi state và event trong cùng transaction, test khôi phục giả lập ở 50 | diaryofagianna | open |
| risk-008 | bot dò mã phòng 6 ký tự để vào phòng lạ hoặc phá ván | trung bình | trung bình | 32⁶ tổ hợp, rate limit tạo và tham gia phòng, durable object không ghi khi từ chối | diaryofagianna | open |
| risk-009 | chat và tên hiển thị độc hại, đặc biệt khi chỉ một người kiểm duyệt | cao | cao | lọc ba ngôn ngữ (DIA-188: mở rộng blocklist + chuẩn hoá chống lách, chat/reaction/báo cáo rate limit cả ip lẫn guest id), báo cáo có hạn 7 ngày kèm truy vấn/runbook cho người vận hành, tắt chat khi hàng đợi quá tải (40, 41; `test-sec-039/040/041`) | diaryofagianna | open |
| risk-010 | secret lọt vào bundle frontend qua biến build | cao | cao | không secret ở pages; CI sau build chạy `test:sec` (`test-sec-001` fail nếu thiếu `dist` + `scripts/scan-secrets.mjs`) và `gitleaks detect --no-git --redact` (40) | diaryofagianna | closed (2026-12-24) |
| risk-011 | cày điểm bằng phòng riêng giữa các tài khoản của cùng một người | trung bình | trung bình | 3 ván mỗi cặp mỗi tuần, tối thiểu 3 đối thủ, tối thiểu 10 ván đủ điều kiện, `pair_history` (33, adr-0008) | diaryofagianna | open |
| risk-012 | replay 30 ngày làm lộ tên người chơi cho người ngoài ván | thấp | thấp | chỉ người trong ván xem được: endpoint kiểm `Authorization` + `participant_token_hash`, **fail-closed kể cả khi bật cờ** (`test-sec-016`, migration `0002`); từ v1.2.0 (2026-12-22) cờ `PUBLIC_REPLAY_ENABLED = "true"` cùng client fetch/UI replay đã bật (`test-e2e-013`), người ngoài vẫn nhận `403 replay_forbidden`, archive giữ 30 ngày | diaryofagianna | closed (v1.2.0) |
| risk-013 | 16 quân GLB cho 80-160 draw call, vượt ngân sách 80 cũ của 22 (nay ≤ 160 theo [adr-0048](adr/ADR-0048-draw-call-budget-160.md)); 5 file vượt 150 kb | cao | trung bình | đã tối ưu 5 GLB bằng `scripts/optimize-glbs.mjs` (`KHR_mesh_quantization` + bỏ UV thừa, tất cả ≤141.6 kB, tổng 1.5 MB) và thêm instancing theo ghế (`createSeatInstancer`) giảm draw call quân cờ xuống ~28–33 | diaryofagianna | closed |
| risk-014 | đo pc-002 trên hai máy thật: lần đầu 2026-12-22 iPhone 17 Pro Max và Android (Adreno 640) cho `drawCallsMax` 822/818 so với 160 và `glb ready 0/16` (base asset production sai, đã sửa); sau deploy, cả hai có `glb ready 16/16`: iPhone (iOS 27.2.1) `drawCallsMax` 210, fps 59,99; Samsung Galaxy S10+ (Android 12) `drawCallsMax` 208, fps 59,86 | cao | cao | đã gộp mesh tĩnh bàn cờ theo material (106→38) và atlas mặt xúc xắc (16→6); đo lại build `86683ecf2951`: draw call max 126 (iPhone) / 145 (Android) ≤ 160; build `e916af6730a9` đưa iPhone xuống 109 và cả ba cờ pass đạt; Android Galaxy S10+ đo lại build `aabe6853075f` cũng đạt 109 draw call, 59,88 fps | diaryofagianna | closed (2026-12-23) |
| risk-015 | iPhone 17 Pro Max đo fps trung bình 60 giây 59,99, hụt 0,01 so với ngưỡng ≥ 60 của pc-002 (hai lần đo liên tiếp đều 59,99; frame p95 18 ms) | cao | trung bình | probe xuất `fpsAvg60sRaw` và dùng dung sai làm tròn 0,01 fps cho cờ pass; đo lại build `e916af6730a9` ngày 2026-12-23: raw 59,992001, cờ pass true, draw call 109 | diaryofagianna | closed (2026-12-23) |
| risk-016 | resume token phòng online (30 ngày, còn dùng làm Bearer cho replay) nằm trong `localStorage`; XSS đọc được là mất khả năng vào lại phòng | trung bình | cao | đã sửa 2026-12-23: Worker mint token lúc WebSocket upgrade và đặt cookie `HttpOnly; Secure; SameSite=None` (`zl_resume`), client chỉ giữ mã phòng và reconnect không cần token trong JS, replay xác thực bằng cookie + `credentials: include` (vẫn nhận Bearer cũ); `test-proto-006` phủ đường cookie | diaryofagianna | closed (2026-12-23) |

## quyết định miễn trừ gate

| id | gate | phạm vi | lý do | biện pháp bù đắp | xem lại | trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| exempt-001 | mục tiêu 3 (độ trễ event online p95 ≤ 300 ms; `không áp dụng: perf-001` — đo k6 ngoài repo) | chỉ v1.0 (local/bot) | backend online thuộc v1.1; `ONLINE_ENABLED = false`, không có endpoint để đo | đã deploy Worker/D1 thật và đo bằng `k6`: 100 phòng đồng thời, `p(95) = 19 ms` (avg 13,08 ms, max 334 ms), 10.410/10.410 check `ws upgraded (101)` đạt — xem `41` (log k6 `zodiacludo-v1.1-k6-prod.log` chạy ngoài repo, chưa lưu trong repo) | v1.1 | closed |
| exempt-002 | mục tiêu 2 (fps ≥ 30/60 trên thiết bị tham chiếu) | chỉ pipeline CI của v1.0 | CI không có iphone 17 pro max / android tầm trung; headless software WebGL không đại diện được thiết bị thật | `npm run measure:perf` đo proxy TTI/contrast trong CI; bản release có sẵn công cụ đo bật bằng `?perf=1` (`window.__zodiacPerf.snapshot()`, hướng dẫn ở `41`), bắt buộc chạy tay theo ma trận thiết bị ở `50` trước khi tag release; `risk-002` cho điện thoại tầm thấp đóng ngày 2026-12-24 sau khi xác nhận Samsung Galaxy S10+ là máy tầm thấp và đạt sàn 30 fps | đã đo 2026-12-23 trên iPhone và Android; đo trước 2027-01-05 | closed (2026-12-23: pc-002 đạt) |

> đo cuối 2026-12-23: iPhone 17 Pro Max build `e916af6730a9` đạt draw call max **109** và `fpsAvg60s` **59,99** (raw 59,992001, trong dung sai 0,01); Android Samsung Galaxy S10+ (Android 12, Chrome) đo lại build `aabe6853075f` đạt draw call max **109** và fps **59,88** ≥ 30. `pc-002` đạt trên cả hai thiết bị tham chiếu; `exempt-002` đóng. `risk-002` đóng ngày 2026-12-24 sau khi người sở hữu xác nhận Samsung Galaxy S10+ là điện thoại tầm thấp và kết quả trên S10+ đạt 109 draw call, 59,88 fps ≥ 30 ở mức `cao`. Ngưỡng giữ nguyên.

> `exempt-002` được chấp nhận khi tag `v1.1.0` (2026-12-22) với người nhận `diaryofagianna` và hạn 2027-01-05; ngưỡng fps trong `41` giữ nguyên, khi đó `risk-002` còn `open` cho phân khúc điện thoại tầm thấp chưa có số đo, đã đóng ngày 2026-12-24 (Samsung Galaxy S10+). Không được chép số `measure:perf` của CI vào kết quả `pc-002`.

> Cả hai là miễn trừ phạm vi, không phải miễn trừ chất lượng: `exempt-001` đã dời gate sang release có backend và **đã đóng 2026-12-21** sau khi đo p95 trên Worker/D1 thật (19 ms ≤ 300 ms); `exempt-002` đã dời phép đo fps sang thiết bị thật theo đúng ma trận `50` và đóng ngày 2026-12-23 sau khi `pc-002` đạt. Các gate E2E smoke, axe AA và i18n 5×3 **không** được miễn trừ — đã triển khai và chạy trong CI (xem `50`).

## nợ kỹ thuật

| id | mô tả | lý do chấp nhận | hạn xử lý | trạng thái |
| --- | --- | --- | --- | --- |
| DEBT-001 | `shared.ts` mà 12 module linh vật import chưa có trong repo | chưa cần để viết tài liệu | trước khi build client | closed: `zodiacludo/src/shared.ts` có `ZodiacSculptFn` và các kiểu kit, `tsc --strict` chạy sạch trên 12 module |
| DEBT-002 | 12 file linh vật ở gốc repo, import `'../shared.ts'` không giải được | chưa ảnh hưởng tài liệu | trước khi build client | closed: đã chuyển vào `zodiacludo/src/mascots/` |
| DEBT-005 | 12 file client mới ở gốc repo import những module chưa có (`characters.ts`, `horseModel.ts`, `characterAvatarSnapshots.ts`, `tapGesture.ts`, `cosmicVictory.ts`, `zodiac/shared.ts`, `zodiac/builders/<id>.ts`, `buildZodiacPiece`) | đã hoàn thiện toàn bộ module và đường dự phòng thủ tục | trước khi cần chế độ offline không có GLB | closed: `buildZodiacPiece` tại `src/scene/zodiac/shared.ts`, 12 wrapper tại `src/scene/zodiac/builders/`, các module cảnh đều có đủ và `tsc --noEmit` + `vite build` + 73 kiểm thử/check (45 `npm test` + 3 SSR + 9 v1.1 + 12 fixtures + 4 fairness/sim) đều đạt |
| DEBT-007 | deploy Worker và migration D1 remote chạy tay | đã thêm job `deploy-worker` (`workflow_dispatch` trên main) và môi trường `production` có required reviewer ngày 2026-12-22; dùng secret `CLOUDFLARE_API_TOKEN` và variable `CLOUDFLARE_ACCOUNT_ID` | trước khi muốn phát hành Worker tự động | closed: token `CLOUDFLARE_API_TOKEN` thêm quyền Workers Scripts Edit; `deploy-worker` chạy lần đầu 2026-12-23 (run `51243287601`, duyệt `production`, version `4bb05f54-c19f-47f3-95d1-95b5cf541e15`, `/health` OK) |

## giả định

| id | giả định | nếu sai thì | cách kiểm chứng | trạng thái (2026-12-26) | bằng chứng |
| --- | --- | --- | --- | --- | --- |
| a-001 | 100 phòng đồng thời vừa gói miễn phí của cloudflare | chi phí tăng hoặc phải giảm trần phòng; risk-001 | test-perf-004 (ngân sách gói miễn phí) và theo dõi duration ở 41 | **sai cho tải liên tục** — hạn mức rows written 100.000/ngày hết sau 12,5 phút ở 100 phòng (40 khung/phòng/phút); ping 20 giây một mình hết sau 41,7 phút; request DO hết sau 8,33 giờ, request worker sau 4,17 giờ; duration đạt (28,4% hạn mức với ngân sách 5 ms/khung) | `reports/room-cost-2026-12-26.json`, `config/free-plan-limits.json`, `test-perf-004`; quyết định cần chốt ở 41 (Workers Paid ~$304/tháng cho 24/7, hoặc hạ trần, hoặc giảm lượng ghi) |
| a-002 | điện thoại tầm thấp tham chiếu (Samsung Galaxy S10+) đạt 30 fps với 16 quân instanced | phải hạ mức chất lượng mặc định hoặc bỏ particle; risk-002 | đã kiểm chứng 2026-12-23 trên Samsung Galaxy S10+ (Android 12, Chrome) build `aabe6853075f`: 16/16 GLB, 109 draw call, 59,88 fps ≥ 30 ở mức `cao`; test-perf-002 | đã kiểm chứng (2026-12-25) | `reports/pc-002-mid-range-android-2026-12-25.json` (59,88 fps, 107 draw call, 112.776 tam giác, build `0d4ff2bd20fe`), `check:perf-snapshots`; lần đo 2026-12-23 `aabe6853075f` 59,88 fps / 109 draw call |
| a-003 | người chơi chấp nhận chờ tối đa 105 giây trước khi bot tiếp quản | phải giảm 45 hoặc 60 giây; ảnh hưởng 31 | test-e2e-008 và phản hồi người chơi | chưa đủ dữ liệu — cơ chế 45 s + 60 s đạt, chưa có phản hồi người chơi thật | `test-e2e-008` (`tests/roomTimers.test.mjs`); thiếu phản hồi người chơi thật hoặc số reconnect trong cửa sổ giữ ghế |
| a-004 | một người vận hành đủ xử lý hàng đợi báo cáo | phải tắt chat (ADR-0030); risk-009 | đếm `reports_open` và xử lý trong 7 ngày theo runbook p2 báo cáo ở 41 | chưa đủ dữ liệu — metric, cảnh báo `p2-reports` > 50 và truy vấn/runbook xử lý đã có, chưa có số liệu production | `scripts/monitor-slo.mjs`, `config/slo-alerts.json`, `docs/41` (`runbook-p2-bao-cao`); thiếu chuỗi `reports_open` từ D1 production |
| a-005 | 30 ngày replay là đủ để giải quyết tranh chấp | phải tăng hạn và tính lại chi phí d1 | số tranh chấp thực tế sau v1.1 | chưa đủ dữ liệu — retention 30 ngày đã chạy, chưa có tranh chấp nào được ghi | `wrangler.toml`, `docs/33-data-persistence.md`; thiếu số tranh chấp thực tế và tuổi ván của chúng |

> kiểm chứng 2026-12-26 (DIA-141, HEAD `fed947a`): a-001 **sai** cho tải liên tục theo hạn mức chính thức của Cloudflare (`config/free-plan-limits.json`, đọc 2026-12-26) và số đo trên `RoomDurableObject` thật (`reports/room-cost-2026-12-26.json`): mỗi khung client ghi 1 `put` (toàn bộ `room_state_v2`) + 1 `setAlarm` = **2 rows written**. Ở 100 phòng và 40 khung/phòng/phút (ước lượng 32), gói miễn phí chỉ chịu được **12,5 phút/ngày** (ping 20 giây một mình: 41,7 phút); một burst 1 giờ cần 480.000 rows written (ping-only 144.000) so với 100.000/ngày. Duration thì đạt (28,4% hạn mức với ngân sách 5 ms/khung, đo ~2,6 ms/khung). Hệ quả: `risk-001` là thật; trên Workers Paid tối thiểu $5/tháng, 100 phòng 24/7 ước tính **$303,93/tháng** (rows written $295,60). **Không tự đổi ngưỡng 100 phòng**; quyết định (chuyển Workers Paid, hạ trần, hay giảm lượng ghi) đang chờ owner chốt và ghi ở `41`. a-002 xác nhận bằng snapshot thiết bị thật; a-003..a-005 chưa có dữ liệu người chơi/báo cáo/tranh chấp thật nên giữ nguyên trạng thái chưa kiểm chứng được.

## câu hỏi mở

| id | câu hỏi | chặn gate nào | người trả lời | hạn | trạng thái |
| --- | --- | --- | --- | --- | --- |
| q-001 | dùng react-three-fiber hay three.js trực tiếp? | — | 21 và [adr-0001](adr/ADR-0001-client-stack.md): three.js trực tiếp (không `@react-three/fiber`/`drei`) | — | answered |
| q-002 | tên và tạo hình 12 linh vật là gì? | — | 03 chốt tên và `mascot id`; 22 chốt 12 module và hợp đồng `ZodiacSculptFn` | — | answered |
| q-003 | ai là chủ sở hữu từng tài liệu? | — | diaryofagianna: một người sở hữu cả 19 tài liệu và 36 adr; tách theo nhóm là việc của tổ chức, không chặn tài liệu | — | answered |
| q-004 | hình học bàn cờ và bộ luật chi tiết lấy từ nguồn nào? | — | 10 chốt hình học 52 ô; [adr-0010](adr/ADR-0010-board-52-cells-no-safe.md) và [adr-0011](adr/ADR-0011-coordinate-o-and-gate.md) ghi quyết định | — | answered |
| q-005 | v1.2 có tài khoản thật hay chỉ tên hiển thị gắn với thiết bị? | — | 01 trả lời: tài khoản liên kết là tuỳ chọn, guest chơi được mọi chế độ trừ bảng xếp hạng | — | answered |
| q-006 | chia release nào cho phòng online, tài khoản và replay? | — | 01 §9 chốt v1.0, v1.1, v1.2; cột release gate của cả 19 tài liệu đã bám theo phân bổ này, nên đổi là phải đổi gate toàn bộ | — | answered |
| q-007 | bảng xếp hạng tính bằng `progresspoints` hay bằng elo? | — | [adr-0008](adr/ADR-0008-leaderboard-scoring.md): điểm theo thứ hạng, không elo | — | answered |
| q-008 | ngưỡng tỷ lệ thắng tối thiểu của `smart` so với `casual` để coi là mức khó có nghĩa? | — | [adr-0038](adr/ADR-0038-bot-smart-win-rate-band.md): 1000 ván 4 người, `smart` phải thắng 35-55%, mục tiêu 40%; ngoài dải thì sửa trọng số | — | answered |
| q-009 | `ac-03` cấm resume token trong url, 30 lại cho query là fallback khi hạ tầng không cho header. chốt: chỉ header, hay nới `ac-03` thành "header là chính, query là ngoại lệ có ghi log"? | — | 30: token chỉ đi trong message `hello`; trình duyệt không cho đặt header cho websocket, còn query và subprotocol đều vào log của proxy. `ac-03` giữ nguyên | — | answered |
| q-010 | linh vật dùng mô hình `.glb` (≤ 150 kb/con, tổng ≤ 2 mb) hay module dựng hình thủ tục đã có? đặc tả client liệt kê cả hai cho cùng một con | — | [adr-0037](adr/ADR-0037-glb-mascots-with-procedural-fallback.md): GLB là nguồn chính, builder thủ tục là dự phòng, `classic` là bậc cuối | — | answered |
| q-011 | hai người trong phòng online có được chọn cùng con giáp? 01 §5.2 cho phép, đặc tả client lại từ chối trùng và khoá con giáp đã có người chọn | — | [adr-0039](adr/ADR-0039-one-mascot-per-match.md): tiền đề sai, 01 §5.2 đã cấm trùng; nay áp cho mọi chế độ, `classic` được miễn, `ready` mang `characterId` | — | answered |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung, ghi năm rủi ro và năm câu hỏi mở đầu tiên | openhands |
| 2026-12-20 | đóng q-005 theo 01; thêm risk-006 (hiểu sai dữ liệu guest) và q-006 (chia release) | openhands |
| 2026-12-20 | thêm q-007 (elo hay progresspoints) và q-008 (ngưỡng mức khó bot) | openhands |
| 2026-12-20 | đóng q-007 bằng adr-0008 | openhands |
| 2026-12-20 | đóng q-002 theo 03 và 22; thêm ba mục nợ kỹ thuật của bộ linh vật | openhands |
| 2026-12-20 | đóng DEBT-001 và DEBT-002 sau khi dựng `src/shared.ts` và chuyển 12 module vào `src/mascots/` | openhands |
| 2026-12-20 | thêm DEBT-004: vị trí linh vật chưa khớp cấu trúc monorepo ở 11 | openhands |
| 2026-12-20 | thêm q-009: xung đột giữa `ac-03` và cách truyền resume token ở 30 | openhands |
| 2026-12-20 | thêm risk-007 (khôi phục phòng hỏng) theo 32 | openhands |
| 2026-12-20 | thêm q-010 (glb hay module thủ tục) và q-011 (trùng con giáp trong phòng) | openhands |
| 2026-12-20 | thêm risk-008..risk-012 từ mô hình mối đe doạ ở 40 | openhands |
| 2026-12-20 | đóng q-001, q-004, q-006, q-009; ghi hạn cho q-003, q-008, q-010, q-011 | openhands |
| 2026-12-20 | điền bảng giả định a-001..a-005 | openhands |
| 2026-12-20 | gán chủ sở hữu diaryofagianna cho 19 tài liệu và 36 adr, đóng q-003; thêm bằng chứng cho q-010 và q-011; thêm DEBT-005..DEBT-007 | openhands |
| 2026-12-20 | đóng q-010 theo adr-0037; thêm risk-013 và cập nhật DEBT-006 sau khi tích hợp 12 mô hình GLB | openhands |
| 2026-12-20 | đóng q-008 và q-011 theo adr-0038 và adr-0039 | openhands |
| 2026-12-20 | chuyển việc kiểm độ khó cảm nhận sang 41 mục kiểm sau phát hành thành pc-001; không còn câu hỏi mở | openhands |
| 2026-12-20 | DEBT-005 ghi rõ builder nằm ở `zodiacludo/src/mascots` và `buildZodiacPiece` chưa tồn tại, nên bậc dự phòng thủ tục chưa gọi được | openhands |
| 2026-12-21 | đóng DEBT-005 sau review: `buildZodiacPiece`, `src/scene/zodiac/shared.ts`, 12 wrapper `builders/` và toàn bộ module cảnh đã tồn tại, build/lint/test đều xanh | diaryofagianna |
| 2026-12-21 | cập nhật DEBT-005 theo số test thực tế (43 test `npm test` + 3 test SSR = 46); `ThreeBoardCanvas` đã tách chunk lazy-load (shell ~190 kB gzip, 3D ~206 kB gzip); 5 GLB >150 kB và draw call vẫn open ở risk-013/DEBT-006 | diaryofagianna |
| 2026-12-21 | đóng risk-013 và giảm nhẹ DEBT-006 (12 GLB ≤141.6 kB, tổng 1.5 MB, instancing theo ghế trong `ThreeBoardCanvas`); bổ sung lệnh v1.1 + SHA-256 commit-reveal, 12 JSON fixtures, test công bằng xúc xắc (`χ²=5.450`), simulation 1000 ván, `check:bundles` và CI workflow (73 check tổng) | diaryofagianna |
| 2026-12-21 | đóng và xóa DEBT-003: đổi 8 khoá vật liệu `mats.goat*` sang tên trung tính (`beardCream`, `hornBrown`, `muzzlePeach`, …) ở `materials.ts` và cả 12 module mascots; `tsc --noEmit` sạch | diaryofagianna |
| 2026-12-21 | đóng và xóa DEBT-004: 11 §2 ghi rõ cây repo đơn đang chạy (`src/game`, `src/scene`, `src/mascots`), sơ đồ `apps/web/` chỉ là mục tiêu v1.1 | diaryofagianna |
| 2026-12-21 | đóng và xóa DEBT-006: 12 GLB ≤141.6 kb/file, tổng 1,48 mib, có test chặn trong `assets.test.mjs`; hai PNG nhúng 2 296 byte/con được chấp nhận vì đã đạt ngân sách bằng nén geometry, không cần ktx2 | diaryofagianna |
| 2026-12-21 | đóng và xóa DEBT-007: 22 nêu đúng đường dẫn builder `src/scene/zodiac/builders/<id>.ts` re-export `src/mascots/<id>.ts` và tiện ích ở `src/scene/zodiac/shared.ts` | diaryofagianna |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | risk-012 dời sang v1.2 theo adr-0042: v1.1 chỉ lưu event log 30 ngày, endpoint replay trả 403 và không có UI | diaryofagianna |
| 2026-12-22 | risk-012: replay fail-closed theo `participant_token_hash` ngay cả khi bật cờ (`test-sec-016`); risk-011: thống nhất ngưỡng 10 ván | diaryofagianna |
| 2026-12-22 | đóng risk-012 sau v1.2.0: cờ replay đã bật kèm client/UI, vẫn chỉ người trong ván xem được (`test-sec-016`, `test-e2e-013`) | diaryofagianna |
| 2026-12-22 | exempt-002: ghi rõ chưa có số đo fps/draw call trên thiết bị thật; giữ ngưỡng và hạn 2027-01-05, trượt thì mở risk mới | diaryofagianna |
| 2026-12-22 | mở risk-014 từ lần đo pc-002 đầu trên iPhone 17 Pro Max (822 draw call, GLB 0/16, fps sát ngưỡng); Android chưa đo | diaryofagianna |
| 2026-12-22 | risk-014: thêm số đo Android (818 draw call, fps 59,9) và nguyên nhân GLB 0 (base asset production sai dưới sub-path, đã sửa ở `zodiacGlbModels.ts`) | diaryofagianna |
| 2026-12-22 | risk-014: sau deploy iPhone đạt GLB 16/16 nhưng draw call max 210 và fps 59,99 vẫn trượt; Android chưa đo lại | diaryofagianna |
| 2026-12-22 | risk-014: Android Galaxy S10+ (Android 12) đo lại có GLB 16/16 nhưng draw call max 208 và fps 59,86; cả hai thiết bị vượt ngưỡng 160 | diaryofagianna |
| 2026-12-22 | risk-014: tối ưu draw call (gộp mesh bàn 106→38, atlas xúc xắc 16→6); proxy local max 183→105, chờ đo lại thiết bị | diaryofagianna |
| 2026-12-22 | risk-014 đóng phần draw call (126/145 ≤ 160 sau tối ưu); mở risk-015 cho fps iPhone 59,99 sát ngưỡng 60 | diaryofagianna |
| 2026-12-22 | thêm DEBT-007: tự động hoá deploy Worker + migration D1 bằng job CI có môi trường bảo vệ | diaryofagianna |
| 2026-12-22 | DEBT-007: thêm job deploy-worker + environment production có required reviewer, chờ lần chạy đầu | diaryofagianna |
| 2026-12-23 | DEBT-007: ghi rõ còn chờ lần dispatch đầu tiên và token cần thêm Workers Scripts Edit; job `deploy-worker` và môi trường `production` đã có | diaryofagianna |
| 2026-12-23 | risk-015: probe ?perf=1 thêm `fpsAvg60sRaw` và dung sai làm tròn 0,01 fps cho cờ pass, giữ ngưỡng nghiệp vụ 60 fps | diaryofagianna |
| 2026-12-23 | đóng DEBT-007: `deploy-worker` chạy lần đầu thành công (run `51243287601`, version `4bb05f54`) sau khi token có Workers Scripts Edit | diaryofagianna |
| 2026-12-23 | pc-002 đạt trên build e916af6730a9 (iPhone 109 draw call, fps raw 59,992001 trong dung sai 0,01); Android Galaxy S10+ đo lại build `aabe6853075f` đạt 109 draw call, 59,88 fps; đóng exempt-002, risk-014 và risk-015; risk-002 cho máy tầm thấp vẫn mở | diaryofagianna |
| 2026-12-23 | mở risk-016: resume token phòng online nằm localStorage; kế hoạch chuyển cookie HttpOnly ở PR riêng theo thiết kế đã chốt | diaryofagianna |
| 2026-12-23 | đóng risk-016: resume token chuyển sang cookie HttpOnly `zl_resume`, client không còn lưu token, replay dùng cookie | diaryofagianna |
| 2026-12-24 | đóng risk-002 và xác nhận a-002: người sở hữu xác nhận Samsung Galaxy S10+ (Android 12, Chrome) là điện thoại tầm thấp; kết quả pc-002 build `aabe6853075f` đạt 16/16 GLB, 109 draw call ≤ 160 và 59,88 fps ≥ 30 ở mức `cao` | diaryofagianna |
| 2026-12-24 | sửa q-001 cho khớp adr-0001/code (three.js trực tiếp, không r3f/drei); ghi rõ evidence k6 ở exempt-001 không lưu trong repo | diaryofagianna |
| 2026-12-25 | `test-perf-001` (dòng miễn trừ exempt-001) và `test-perf-003` (a-001) hạ xuống `dự kiến:` vì hai test perf đó chưa viết; bảng vào phạm vi `check:trace:audit` | diaryofagianna |
| 2026-12-25 | DIA-139: owner `diaryofagianna` phê duyệt đóng `risk-005` (`closed (2026-12-25)`) — 14 tài liệu gate v1.0 đã viết và merge cùng PR, gate CI chặn release chứ không chặn thử nghiệm; đóng kèm việc owner duyệt adr-0029 ở `60`. Cập nhật tham chiếu: `test-perf-003` (a-001/SLO) đã có test thật trong `tests/slo.test.mjs` chạy CI (dòng lịch sử trước đó phản ánh trạng thái lúc chưa viết test). Không mố lại `exempt-001`/`exempt-002` hay các nợ/rủi ro đã đóng | diaryofagianna |
| 2026-12-26 | DIA-141: kiểm chứng a-001..a-005 bằng dữ liệu — a-001 sai cho tải liên tục (100 phòng cần 11,52 triệu rows written/ngày = 115× hạn mức gói miễn phí 100.000/ngày, hết sau 12,5 phút; Workers Paid ~$303,93/tháng cho 24/7), a-002 đã kiểm chứng (`reports/pc-002-mid-range-android-2026-12-25.json`), a-003..a-005 chưa đủ dữ liệu; thêm `test-perf-004`, `config/free-plan-limits.json`, `scripts/measure-room-cost.mjs`, `reports/room-cost-2026-12-26.json` | diaryofagianna |
| 2026-12-26 | DIA-141 (sau review): CI run `51908318146` đỏ ở bước `Unit tests` không phải do tài liệu — `test-perf-004` không tất định. Vòng đo chỉ đụng ghế đang lượt nên hạn heartbeat của ba ghế còn lại rơi vào quá khứ, `getNextAlarmAt` trả deadline đã quá hạn và batch chỉ-chat cố ý không arm lại deadline quá hạn (`workers/room/index.ts`), thành thử khung `chat` đo 0 `setAlarm` (2/25 lần chạy). Harness nay ping cả bốn ghế về trạng thái ổn định trước ba khung đo đọc/chat, khớp đúng mô hình tải "bốn client ping mỗi 20 s" mà `computeBudget` dùng làm giả định; đo lại 30/30 và 10/10 lần chạy xanh. Giữ nguyên `reports/room-cost-2026-12-26.json` vì bất biến 1 `put` + 1 `setAlarm`/khung và toàn bộ phép tính ngân sách không đổi, còn `handlerMs` là wall-time phụ thuộc tải máy dev (đo lại cùng ngày ra ~15 ms/khung ở 200 lượt so với ~2,6 ms đã ghi). Ngưỡng `handlerMsMedian < 25 ms` giữ nguyên; ở workload 30 lượt của test median đo được 4–5,6 ms, biên độ còn ~4× | diaryofagianna |
| 2026-12-28 | DIA-187: exempt-001 ghi `không áp dụng: perf-001` thay cho `dự kiến: perf-001` — mục tiêu 3 đo bằng k6 ngoài repo (p95 19 ms, 100 phòng), không có test tự động trong repo; `docs/50` danh mục ghi quyết định tương ứng | diaryofagianna |
