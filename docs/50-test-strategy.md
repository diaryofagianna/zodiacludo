# 50 · test strategy

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 01, 10, 11 | — | 2026-12-22 |

> mục đích: định nghĩa cách kiểm chứng sản phẩm và truy vết yêu cầu tới test.
> ngoài phạm vi: nội dung luật (xem 10) và thiết kế engine (xem 11).
>
> **trạng thái hiện tại (2026-12-21):** đã triển khai các cổng kiểm chứng cục bộ & CI trong repo:
> - **đã có:** `npm test` (50 test, gồm `test-unit-001` cho guest id UUID v4 cục bộ theo `ac-02` / `req-prod-002`, replay command-log khớp `replayGame`, và kiểm tra mã phòng 6 ký tự), `npm run test:v11` (9 test cho `start`, `take_control`, `leave`, `timeout`, commit–reveal SHA-256), `npm run test:fixtures` (12 fixture JSON chuẩn kèm `stateHash` SHA-256 tại `tests/fixtures/`), `npm run test:standings` (4 test SSR), `npm run test:coverage` = `scripts/check-coverage.mjs` (DIA-165, nối CI và `test:all`): đo LCOV trên 10 file unit test, phạm vi 26 file logic UI thuần Node liệt kê từ đĩa — file trong phạm vi không được nạp tính 0% và đánh trượt; ngưỡng engine `rules.ts` 95/90 (~97.8% line / ~92.1% branch), `guestId.ts` 80/80 (~91.8% / ~90.5%), toàn phạm vi line/branch ≥ 80% (đạt ~94.4% line / ~86.9% branch, 6594/6989 dòng); con số lẻ lệch nhẹ theo bản vá Node 22, `npm run check:bundles` (kiểm ngân sách JS gzip shell ≤300 kB, 3D ≤400 kB), `.github/workflows/ci.yml`, và `npm run test:sim`:
>   - `test-prop-004`: 10⁶ lần rút PCG32, `χ² = 5.450` (< `15.086`, `α = 0.01`, `df = 5`).
>   - `test-sim-001`: 200 ván 4 `casual` kết thúc 100% (101 tự kết thúc, 99/200 chạm `turn_cap = 2000`), 0 vi phạm bất biến trên 766.615 lần kiểm `assertInvariants`; độ dài p50/p75/p95 = 1990/2000/2000; 54.712 lượt bị chặn (`turnended` `no_moves`), 55.893 lần tung bị bỏ qua (`rolled` `skipped=true`), trung bình 305,62 lần bắt quân/ván.
>   - `test-sim-002`: 1.000 ván (`1 smart + 3 casual`, luân phiên ghế 250 ván/ghế) — tỷ lệ **thắng** của `smart` (kể cả thắng theo xếp hạng khi chạm trần, adr-0041): 1 xúc xắc `36,3%` (552 ván tự kết thúc trong đó smart thắng 184, 448 chạm `turn_cap = 2000` trong đó smart thắng 179, 5 hoà, `avgCaptures = 292,04`, p50/p75/p95 = 1903/2000/2000, tỷ lệ thắng smart theo ghế 0–3 = 35,6/35,6/32,4/41,6%); 2 xúc xắc `53,1%` (939 tự kết thúc trong đó smart thắng 501, 61 chạm trần trong đó smart thắng 30, 1 hoà, `avgCaptures = 405,87`, p50/p75/p95 = 1125/1441/2000, theo ghế = 55,2/53,2/54,4/49,6%). Cả hai nằm trong dải 35–55% của adr-0038.
>   - DIA-190 (2026-12-28, adr-0051): `test-sim-002` chặn thêm dải trên `finished.smartWinPct` (nhóm ván tự kết thúc, không gồm `turn_cap`) — 1 xúc xắc 184/552 = **33,33%** nằm trong dải riêng **30–55%**; 2 xúc xắc 501/939 = **53,35%** nằm trong dải **35–55%**; dải tổng 35–55% của adr-0038 giữ nguyên cho cả hai chế độ.
>   - DIA-191 (2026-12-28, cùng seed `test-sim-002`, 1000 ván mỗi chế độ): tỷ lệ **ghế dẫn đầu ở lượt N thắng chung cuộc** (mẫu số là ván hoàn tất ít nhất N lượt; ngoặc là `leaderWins/gamesReached`, `ties` = đồng hạng đầu bảng tại N) — 1 xúc xắc: N=800 **51,07%** (502/983, 11 ties), tự kết thúc 56,64% (303/535) / chạm trần 44,42% (199/448); N=1200 **56,14%** (503/896, 4), 60,71% (272/448) / 51,56% (231/448); N=1600 **63,64%** (441/693, 5), 72,65% (178/245) / 58,71% (263/448). 2 xúc xắc: N=800 **61,24%** (493/805, 6), 63,31% (471/744) / 36,07% (22/61); N=1200 **61,99%** (274/442, 6), 63,25% (241/381) / 54,10% (33/61); N=1600 **60,37%** (99/164, 2), 62,14% (64/103) / 57,38% (35/61). Không đổi luật, fixture hay ngưỡng; số liệu nằm trong `leaderAtTurn` của JSON.
>   - `test-sim-003` (DIA-72): thởi gian gọi `chooseBotChain` đo bằng `performance.now()` (không tính `apply()` hay delay 600–900 ms) — p95 của `smart` **0,0718 ms** (1 xúc xắc, 419.406 lần gọi) và **1,2927 ms** (2 xúc xắc, 335.829 lần gọi); p95 toàn bộ nước bot là 0,0424 / 0,4795 ms. Ngưỡng chặn là p95 ≤ 5 ms (12 §đo chất lượng); giá trị max đơn lẻ là 18,91 ms / 206,12 ms (nhiễu GC/JIT). Số đo local chạy ngày 2026-12-25 trên Node 22 Windows trước khi commit (rules/bot giữ nguyên, mất ~479 giây khi bật đo); bản CI chạy trong job `simulation` trên chính commit phát hành và lưu JSON `reports/sim-latest.json` vào artifact `sim-report-<run_id>`.
> - **browser gates đã có trong CI:** `npm run test:browser` gồm E2E smoke (`test-e2e-001/004/006`), axe WCAG 2.1 AA (`test-a11y-001`: 0 serious/critical, 44 px, tương phản) và i18n 5 khung hình × 3 ngôn ngữ (`test-i18n-001/002`); `npm run check:trace` chặn CI nếu ma trận truy vết lỗi thời. Khi chạy local cần Chrome (`CHROME_PATH`) hoặc bản Chromium do playwright cài.
> - **đã đo (`npm run measure:perf`, headless Chrome + 4G giả lập, 2026-12-21):** proxy TTI (nút vào chơi đầu tiên) **1250 ms (1,25 s)** ≤ 3 s; home sau **8061 ms (8,06 s)** do màn hình boot cố ý 5,6 s; 0 vi phạm `color-contrast`; fps headless software WebGL 60,2 — **không** thay thế phép đo fps trên thiết bị thật. Kết quả JSON tại `reports/perf-measurement.json`.
> - **đã diễn tập local (2026-12-21):** `npm run rehearse:rollback` đổi artifact frontend đang phục vụ từ bản lỗi sang bản tốt, xác nhận state trong localStorage sống qua cả hai lần đổi; 7/7 kiểm đạt, rollback xác nhận trong 87 ms (`reports/rollback-rehearsal.json`).
> - **đã diễn tập prod (2026-12-21, lần đầu):** rollback worker 4,4 s, tắt/bật cờ `online` 24,4 s, khôi phục d1 từ time travel 3,1 s (canary bị đảo ngược) — cả ba đều dưới ngưỡng ở `41`; sau diễn tập `/health`, WS 101/403, 10 bảng d1 và migration đều nguyên vẹn. Evidence `reports/prod-rollback-drill.json`.
> - **diễn tập bổ sung 2026-12-21:** cờ `chat` tắt/bật trên prod (chat bị từ chối `unsupported_type` rồi chấp nhận lại), leaderboard đóng/mở (`403 leaderboard_disabled` → `200 {"entries":[]}` → đóng lại). Rollback sang **mã khác** (build `continuity-canary` → bản không có build tag) khi một ván đang ở pha `MOVE` với roll hoạt động: `matchId`, `seq`, `activeRollId`, `controllerEpoch`, `gamePhase` đều giữ nguyên và lệnh `ping`/`requestsnapshot` vẫn chạy. Evidence `reports/prod-flags-continuity.json`.
> - **DIA-136 restore local từ backup artifact thật (2026-12-24):** GitHub Actions run `51568974628`, artifact `17760457384`; age v1.4.0 decrypt thành công, restore vào Wrangler D1 local 14 bảng (13 nghiệp vụ + `d1_migrations`), SQLite integrity `ok`, RTO `239853 ms` (4 phút), plaintext đã nghiền/xóa, không có cleanup error. Evidence: `reports/restore-rehearsal-51568974628.json`. Đây là kết quả local riêng, không gọi Cloudflare; remote scratch drill đã được thực hiện độc lập và PASS (xem evidence remote ngay dưới).
> - **DIA-136 remote D1 scratch restore (2026-12-24):** cùng artifact run `51568974628` được giải mã và nạp vào scratch Cloudflare mới; integrity `ok`, 14 bảng, `schemaMatch=true`, `rowCountDeltas={}`, 48.791 dòng; RTO `102586 ms` (102,6 giây); scratch đã xóa và xác minh không còn trong Cloudflare inventory, plaintext đã nghiền/xóa, `cleanup.errors=[]`; production chỉ đọc đối chiếu, không ghi. Evidence: `reports/restore-rehearsal-51568974628-remote.json`.
> - **Chu kỳ hàng quý — DIA-136:** trước remote scratch restore, xác minh private key age vẫn nằm ngoài repo và có ACL giới hạn bằng `scripts/verify-d1-backup-key.ps1`; script kiểm tra SHA-256 artifact và giải mã ra null sink nên không tạo plaintext. Chọn artifact backup gần nhất còn hạn, chạy remote drill trên scratch mới, production chỉ đọc đối chiếu, kiểm schema/row counts/integrity/RTO, xóa scratch + plaintext, lưu report và cập nhật checklist. Không đánh dấu PASS chỉ vì file key tồn tại; cần `result=PASS` từ kiểm tra giải mã và report remote.
> - **Xác minh private key (2026-12-24):** `scripts/verify-d1-backup-key.ps1` trả `PASS` với artifact run `51568974628`, age v1.4.0, SHA-256 đúng, exit code `0`, key ngoài repo, không có ACL read grant rộng và không ghi plaintext. Evidence: `reports/backup-key-verification-51568974628-20261224.json`.
> - **đo trên prod v1.1 (2026-12-21):** Worker/D1 thật đã deploy (`zodiac-ludo-worker.diaryofagianna.workers.dev`), migration chạy 13 lệnh thành công. `k6` 100 phòng đồng thời: `zodiac_cmd_latency_ms` p95 **19 ms** (avg 13,08 ms, max 334 ms) ≤ 300 ms, 10.410/10.410 check `ws upgraded (101)` đạt; `exempt-001` đã đóng ở `61`. Origin sai bị từ chối 403, origin hợp lệ nâng cấp 101 — khớp `req-sec-002`. Evidence: `zodiacludo-v1.1-k6-prod.log`.
> - **đã nối vào CI/`test:all` (2026-12-22, v1.2):** `npm run test:v12` dùng SQLite trong bộ nhớ nạp toàn bộ migration `0001`–`0004` để kiểm OIDC + PKCE, refresh rotation/reuse detection (`test-sec-018`), ES256/khoá ký 90 ngày (`test-sec-019`), xoá tài khoản 30 ngày (`test-sec-008`), các điều kiện tính điểm (`test-unit-046`), chống cày `pair_history` (`test-unit-047`), ngưỡng 10 ván (`test-sec-020`), replay đầu-cuối (`test-e2e-013`, so khớp `reason`/`humanwinnerseat`/`rankingeligible`/`placement`/`progresspoints` với `matchended`) và chạm quân một đích đi ngay (`test-unit-063`, adr-0045). `test:e2e:online` có thêm `tests/e2e/onlinev12.spec.ts` (`test-e2e-023..026`: bảng tài khoản/leaderboard và các ca đăng nhập/refresh popup với API được stub). `tests/v12.test.mjs` hiện có 14 test (bổ sung `test-sec-021/022/023/025`, `test-unit-062/063`). Ma trận truy vết sinh lại có 131 dòng.
> - **đã nối vào CI/`test:all` (2026-12-22):** `npm run test:proto` (13 check protocol + 6 check vòng đời ghế/rate limit trong `tests/roomTimers.test.mjs` = 19), `npm run test:sec` (15 test, gồm `test-sec-012` kill switch `online`, `test-sec-013` kill switch `chat`, `test-sec-014` cờ leaderboard mặc định tắt, `test-sec-016` replay fail-closed theo người trong ván, `test-sec-017` leaderboard `LIMIT 100`) và `npm run test:e2e:online` (9 test: 5 v1.1 `test-e2e-007/016/017/021/027` + 4 v1.2 `test-e2e-023..026`, chạy với Worker local sau khi apply migration D1 local). `test:browser` dùng `testIgnore` để tách riêng online E2E khỏi 22 gate v1.0. Ma trận truy vết có 131 dòng; các id `test-unit-020/021`, `test-proto-006`, `test-e2e-008/009`, `test-e2e-018..022`, `test-sec-015/016/017` và `test-proto-014/016/017/018/019` đã trỏ tới test có thật và đúng hành vi (xem lịch sử thay đổi).
> - **đợt bảo mật 1/3 (2026-12-23):** origin vòng lặp không còn được tin mặc định ở CORS, `safeRedirect` và `postMessage` của luồng đăng nhập — cờ Worker mới `ALLOW_LOCALHOST_ORIGINS` mặc định tắt, CI bật cục bộ cho online E2E bằng `wrangler dev --local --port 8787 --var ALLOW_LOCALHOST_ORIGINS:true`. `test-sec-002` đổi thành “từ chối localhost mặc định, chỉ nhận khi bật cờ”, thêm `test-sec-026` (route `/api/auth/*` không bao giờ vọng lại origin loopback khi cờ tắt), `test-sec-027` (Room DO chặn origin lạ **trước khi** đọc trạng thái — `GET /api/rooms/:code` không để lại lần đọc storage nào) và `test-sec-028` (60 lần tra mã phòng mỗi phút theo ip băm, lần 61 trả `429` + `retry-after` và **không đánh thức** room DO). Kèm `test-e2e-028`: batch không đổi trạng thái (vd `ping`) vẫn re-arm ô alarm duy nhất của Durable Object và alarm mới phải ở tương lai. `test:sec` 15→18, `test:proto` 19→20 (13 protocol + 7 roomTimers), ma trận truy vết 131→142 dòng.
> - **browser gates chạy trên bản build production (2026-12-24):** `playwright.config.ts` dựng `npm run build` rồi phục vụ bằng `vite preview --port 3000 --strictPort` (webServer timeout 300 s) thay cho `npm run dev`, để cổng kiểm đúng artifact tĩnh như Pages (CSP production, PWA, asset băm); `workers: 1`, `fullyParallel: false`, `retries: 1` khi CI và 0 khi chạy tay. Chạy local với `CI=1` trên bản build: smoke 3/3 (45,3 s), a11y 3/3 (47,5 s), i18n 16/16 (3,2 phút).
> - **đợt 2 (2026-12-24, hai lỗ hổng sản phẩm):** thêm `test-e2e-031` (ván online kết thúc vì đối thủ bỏ cuộc → bảng hạng đúng theo `matchended`, không có nút chơi lại, `req-proto-016`/`req-seat-011`/`ac-31`) và `test-e2e-032` (ép mất WebGL context giữa ván → `BoardFallback` 2d vẫn tung và đi được, `req-cli-018`/`ac-32`). `tests/standings.test.tsx` 4→7 test SSR (`src/game/onlineStandings.ts`, bảng kết quả online trong `src/components/GameModals.tsx`, `src/components/BoardFallback.tsx`); `test:browser` 22→23 gate, `test:e2e:online` 9→10 test, ma trận truy vết 146→152 dòng. Online e2e chạy với `CHROME_PATH` trỏ Chromium do playwright cài vì máy dev không có Chrome.
> - **đợt 3 (2026-12-24, dọn code chết + hoist cửa origin):** xoá `src/components/VictoryOverlay.tsx` (192 dòng, không còn đường nào trong app tới được — `App.tsx` chỉ dựng `VictoryModal`) cùng nhánh `onBackToLobby`/`isHost` ngủ đông trong `GameModals.tsx`, trường `isHost` trong `src/hooks/useOnlineRoom.ts` (không còn ai đọc — `LobbyScreen.tsx` tự tính từ `room.hostClientId`) và 6 khoá i18n mà màn đó dùng riêng (`victoryTitle`, `victoryBotTitle`, `rankingTitle`, `backHome`, `drawTitle`, `backToLobby`) ở cả vn/en/ru. Bốn test SSR từng nhắm overlay được viết lại trên `VictoryModal` (`Tied #1`, `Bot won the race — excluded from player rankings`, `Draw — turn limit reached`) nên `test:standings` vẫn 7 test và `ac-16`/`ac-17`/`ac-18` vẫn có gate thật; `scripts/gen-traceability.mjs` đổi ánh xạ `standings.test.tsx` sang `src/components/GameModals.tsx`. Phía Worker, `isWorkerOriginGatedRoute` trong `workers/room/security.ts` khiến router trả `403 origin_not_allowed` cho origin lạ ở `/api/rooms/:code`, `/room/:code`, `/api/matches/:id/replay`, `/api/leaderboard` — không còn đánh thức room DO, không gọi `RATE_SHARD`, không chạm D1 (`/health` và `/api/auth/*` đứng ngoài, room DO vẫn kiểm lại); thêm `test-sec-030` nên `test:sec` 19→20, ma trận truy vết 152→153 dòng.
> - **còn chờ hạ tầng ngoài (hoặc đã miễn trừ có ghi ở `61`):** Lighthouse CI (TTI 4G chuẩn). Coverage toàn phạm vi UI **đã nối CI** từ 2026-12-24 (DIA-165, `scripts/check-coverage.mjs`, phạm vi chấp nhận có ghi rõ ở §cổng chất lượng). `pc-002` trên iPhone 17 Pro Max build `e916af6730a9` và Samsung Galaxy S10+ build `aabe6853075f` (điện thoại tầm thấp, Android 12, Chrome: 109 draw call, 59,88 fps ≥ 30 ở mức `cao`) đã đo xong; `exempt-002` đóng ngày 2026-12-23, `risk-002` và `a-002` đóng/xác nhận ngày 2026-12-24. `k6` load test, p95 online (`exempt-001`) và diễn tập rollback worker/d1/cờ trên prod **không còn** nằm ở đây — đã đo/diễn tập xong trên prod.

## chiến lược theo tầng

| tầng | phạm vi | công cụ | chạy khi nào | gate |
| --- | --- | --- | --- | --- |
| `unit` | engine, tiện ích, quy tắc biên | node với `check()` tự viết | mỗi push | v1.0 |
| `prop` | bất biến của luật: 52 ô, không xuyên quân, không vượt trong đường đích | node, seed cố định (không dùng fast-check) | mỗi push | v1.0 |
| `sim` | simulation hàng loạt bot đấu bot | `tests/sim.test.mjs` (`npm run test:sim`) | mỗi push lên `main`, nightly 03:17 UTC (`schedule` trong `ci.yml`) và trước release / chạy tay (`workflow_dispatch`) | v1.0 |
| `proto` | envelope, seq, idempotency, reconnect, `controllerEpoch` | node với `RoomCore`/mock websocket | mỗi push | v1.1 |
| `e2e` | luồng người chơi, khoá camera, `take_control` | playwright | mỗi pr và trước release | v1.0 |
| `perf` | ngân sách bundle và khung hình ở 22 | `measure:perf` (proxy), `check:perf-snapshots` (snapshot thiết bị thật theo dõi trong git) và HUD `?perf=1` trên thiết bị thật | mỗi pr (proxy + snapshot); đo tay trước release | v1.0 |
| `sec` | resume token, origin, rate limit | node và playwright | mỗi push | v1.1 |
| `i18n` | 5 khung hình quy định, vi/en/ru | playwright | mỗi pr | v1.0 |
| `a11y` | 44 px, tương phản, bàn phím | axe-core/playwright và kiểm tay | mỗi pr | v1.0 |
| `load` | 100 phòng đồng thời, rate limit | k6 | trước release | v1.1 |

tên test mang tầng và id: `test-<tầng>-NNN`, ví dụ `test-unit-011` cho luật xuất quân, `test-unit-012` cho bất biến không xuyên quân. id test được cấp một lần và không tái sử dụng.

## fixtures luật

*định dạng một fixture: state đầu, danh sách command, state hoặc event mong đợi.*

định dạng một fixture:

```
{
  "name": "maximal-dice-rejects-greedy",
  "doc": "req-dice-008",
  "diceMode": 2,
  "seed": "9f2c...",
  "state": { "...": "matchstate đầy đủ" },
  "commands": [
    { "type": "roll", "actorId": "u0", "at": 1000, "payload": { "controllerEpoch": 0 } },
    { "type": "move", "actorId": "u0", "at": 1100,
      "payload": { "rollId": "r1", "controllerEpoch": 0, "pieceId": 3, "die": 1 } }
  ],
  "expect": { "events": ["rolled", "moved"], "stateHash": "sha256:...", "error": null }
}
```

quy tắc:

- mỗi `req-rule-*`, `req-dice-*`, `req-seat-*` **must** có ít nhất một fixture, ghi id yêu cầu ở trường `doc`.
- fixture âm **must** khẳng định state không đổi: `stateHash` bằng state ban đầu và `error` khác `null`.
- `stateHash` = sha-256 của canonical json (key sắp xếp, không khoảng trắng).
- fixture chạy offline; `at` và `deadlineAt` là dữ liệu, không đọc đồng hồ.

fixture then chốt (mỗi `req-rule-*`, `req-dice-*`, `req-seat-*` có ít nhất một fixture; mã yêu cầu ghi ở trường `doc` của fixture):

| file | nội dung | yêu cầu (`doc`) |
| --- | --- | --- |
| `001-deploy-one-six.json` | chỉ 1 hoặc 6 mới xuất quân | req-rule-001, req-rule-002, req-rule-003, req-rule-004, req-rule-005, req-rule-020, req-dice-002 |
| `002-start-blocked-by-own.json` | quân mình chặn ô xuất phát | req-rule-009, req-rule-019 |
| `003-no-jump.json` | không đi xuyên quân | req-rule-008 |
| `004-capture.json` | bắt quân, mất toàn bộ tiến độ | req-rule-006, req-rule-010 |
| `005-gate-exact.json` | vượt ô cửa bị từ chối | req-rule-011, req-rule-012 |
| `006-target-order.json` | gán nấc đích 6, 5, 4, 3 | req-rule-013, req-rule-015, req-rule-016 |
| `007-no-overtake.json` | không vượt nhau trong đường đích | req-rule-007, req-rule-014 |
| `008-turn-cap.json` | dừng ở trần lượt gốc (2000); ghế dẫn đầu xếp hạng thắng | req-rule-017, req-rule-018, req-rule-021, req-rule-022 |
| `009-forfeit-last.json` | forfeit/nhóm b xếp cuối, phiên kết thúc | req-seat-001, req-seat-003, req-seat-006, req-seat-009, req-seat-011 |
| `010-maximal-dice.json` | từ chối nước tham lam, chuỗi 2 xúc xắc tối đa | req-dice-004, req-dice-005, req-dice-006, req-dice-007, req-dice-008, req-dice-009, req-dice-011 |
| `011-no-home-same-session.json` | cấm vào đích trong cùng phiên tung | req-dice-001, req-dice-003, req-dice-010 |
| `012-take-control.json` | trả quyền sau khi bot hoàn tất lượt | req-seat-002, req-seat-004, req-seat-005, req-seat-007, req-seat-008, req-seat-010 |

## simulation hàng loạt

| mục tiêu | số ván | cách chọn seed | bất biến phải đúng |
| --- | --- | --- | --- |
| ván luôn kết thúc, không treo | 1000 ván 4 người (`smart` + 3 `casual`), tối thiểu 200 ván `casual` | seed cố định, tăng dần theo ván | 100% kết thúc; 0 vi phạm `inv-01..inv-14`; `turnCount ≤ 2000` |
| phân bố độ dài ván | như trên | như trên | báo cáo p50, p75, p95 |
| công bằng xúc xắc | ≥ 10⁶ lần đổ | — | chi-square với `α = 0.01` |
| tỷ lệ thắng `smart` so với `casual` | như trên | như trên | 35–55% (mục tiêu 40%, adr-0038) trên tỷ lệ tổng; thêm dải trên `finished.smartWinPct`: hai xúc xắc 35–55%, một xúc xắc 30–55% (adr-0051, DIA-190); tách báo cáo ván tự kết thúc và `turn_cap` |
| ghế dẫn đầu ở lượt N thắng chung cuộc (DIA-191) | như trên (`test-sim-002`) | như trên | báo cáo `leaderAtTurn` cho N = 800/1200/1600 ở cả hai chế độ xúc xắc, tách `finished`/`turnCap`; chỉ đo, không đặt ngưỡng và không đổi `TURN_CAP` |
| thởi gian chọn nước bot | mọi lần gọi `chooseBotChain` trong `test-sim-002` (hơn 1,3 triệu lần mỗi chế độ) | seed cố định như trên | p95 ≤ 5 ms cho cả `smart` lẫn toàn bộ (test-sim-003); chỉ đo hàm chọn nước bằng `performance.now()`, không tính `apply()` và delay 600–900 ms |

lệnh chạy thật trong repo (npm, repo đơn không phải pnpm workspace và không có gói `@zodiac/sim`):

```
# Chạy đủ test-prop-004, test-sim-001, test-sim-002 và test-sim-003; mặc định ghi reports/sim-latest.json
npm run test:sim

# Chỉnh đường dẫn file JSON đầu ra (CI upload chính reports/sim-latest.json)
node tests/sim.test.mjs --out reports/sim-42.json
```

Seed cố định tất định: `sim001-seed-<0..199>` cho `test-sim-001` và `<label>-seed-<0..999>` với `label` là `test-sim-002-one` / `test-sim-002-two` (ghế `smart` = `Math.floor(i / 250)` nên mỗi ghế đúng 250 ván). Cùng seed và cùng bộ luật cho cùng kết quả ván và tỷ lệ thắng; chỉ phân phối thởi gian đo (đo bằng đồng hồ tường) thay đổi giữa các máy.

đầu ra json (`reports/sim-latest.json`, cấu trúc `schemaVersion: 1`): gồm `commitSha` (lấy từ `GITHUB_SHA` trong CI, hoặc `git rev-parse HEAD` khi chạy tay), `generatedAt`, `durationMs`, `environment` (Node, CPU, nền tảng, run id/event/ref của GitHub), `thresholds`, và báo cáo từng kịch bản (`testProp004`, `testSim001`, `testSim002`, `testSim003`). Mỗi kịch bản `test-sim-002` ghi đủ:

- `turnLength`: `min`, `max`, `p50`, `p75`, `p95` và `histogram` theo thùng 100 lượt (thùng cuối là `2000` lượt chạm trần).
- `blockedTurns` và `blockedTurnPct` (số event `turnended` có `reason === "no_moves"` — lượt gốc kết thúc vì bị chặn không có nước hợp lệ) cùng `blockedRolls` (số event `rolled` có `skipped === true`, gồm cả lần tung bị chặn nhưng vẫn có lượt thưởng hai xúc xắc). Định nghĩa cũng ghi trong trường `definitions` của json.
- `captures` (`total`, `avgPerGame`), `finished` (số ván tự kết thúc, %, số smart thắng, % thắng smart trong nhóm này, `winBandPct` và `inBand` theo adr-0051) tách khỏi `turnCap` (số ván chạm trần, %, số hoà `draws`, smart thắng trong nhóm), và `invariantChecks` (đếm số lần gọi `assertInvariants`; mọi ván kết thúc 100%, 0 vi phạm). `finishedWinBandPct` ở cấp kịch bản và `thresholds.finishedSmartWinPct` ghi dải đang áp cho từng chế độ xúc xắc.
- Tỷ lệ thắng theo ghế ở hai góc: `smartWinByRotatedSeat` (smart thắng bao nhiêu trên 250 ván ở từng ghế nó ngồi — đo độ mạnh riêng của ghế) và `winsBySeat` (tổng số lần ghế 0..3 làm `winner` trên 1.000 ván kể cả thắng theo trần, công thức `turnCapWinner`).
- `decisionLatencyMs`: `count`, `p50Ms`, `p95Ms`, `maxMs` tách riêng `smart` và `all` (mục `testSim003` gom lại kèm cờ `pass`).
- `leaderAtTurn` (DIA-191): `checkpoints` `[800, 1200, 1600]`, `definition`, và `byCheckpoint["800"|"1200"|"1600"]` với ba nhóm `all`, `finished`, `turnCap`; mỗi nhóm gồm `gamesReached` (ván hoàn tất ít nhất N lượt), `leaderWins`, `ties` (đồng hạng đầu bảng tại mốc N, không có ghế dẫn đầu duy nhất) và `pct` = `leaderWins / gamesReached * 100`. Ghế dẫn đầu tại N lấy bằng `turnCapWinner(state)` ngay sau event `turnended` thứ N (trước khi lượt N+1 tung).

Lịch nightly và chặn trước release trong `.github/workflows/ci.yml` (khớp chiến lược tầng `sim` ở bảng trên):

- `on.schedule` đặt cron `17 3 * * *` (03:17 UTC mỗi ngày) trên nhánh `main`. Trên sự kiện `schedule` job `simulation` chạy (`if` cho phép `schedule`), còn `verify` đặt `if: github.event_name != 'schedule'` để không chạy lại bộ browser/online e2e mỗi đêm, và `deploy`/`deploy-worker` vốn chỉ chạy cho `push`/`workflow_dispatch`. Khi không có commit mới, kết quả nightly là phép kiểm chéo định kỳ trên cùng mã nguồn, không phải bằng chứng release mới.
- Job `simulation` chạy trên mọi push lên `main` (bao gồm commit release được merge trên `main`), trên `workflow_dispatch` chạy tay trước release, và `npm run test:sim` cũng nằm trong `npm run test:all`. Vì vậy mọi commit release đều có một lượt chạy simulation gắn đúng `commitSha` của commit phát hành.
- Bước cuối job `simulation` upload `reports/sim-latest.json` bằng `actions/upload-artifact@v4` với tên `sim-report-${{ github.run_id }}` (giữ 30 ngày, `if: always()` + `if-no-files-found: warn` để không che mất mã lỗi thật của test). Lưu ý: máy chạy GitHub-hosted là runner Linux/Node, không phải điện thoại tầm trung vật lý — cổng ≤ 5 ms p95 ở đây là chốt chặn hồi quy thuật toán chọn nước, còn ngân sách khung hình máy thật do `pc-002`/`?perf=1` đảm nhiệm.

## test giao thức

| kịch bản | mong đợi | message liên quan |
| --- | --- | --- |
| message gửi trùng | chỉ xử lý một lần | `move` cùng `cmdId` |
| mất thứ tự hoặc lỗ hổng `seq` | client xin snapshot | `moved`, `requestsnapshot` |
| reconnect giữa ván | khôi phục đúng state | `hello`, `welcome` |
| lệnh mang `controllerEpoch` cũ | bị từ chối, state không đổi | `move`, `roll` |
| lệnh mang `rollId` cũ | bị từ chối | `move` |
| hai kết nối cùng token | kết nối cũ bị đóng | `hello` |

## end to end

| luồng | thiết bị hoặc trình duyệt | mong đợi |
| --- | --- | --- |
| chơi trọn ván với bot, không tài khoản | chrome android | ván kết thúc, có xếp hạng |
| chơi tại chỗ 4 người trên một máy | chrome android | chuyển lượt đúng, không có đồng hồ |
| tạo phòng và chơi 2 người (v1.1) | chrome và safari | mã phòng vào được, ván bắt đầu |
| rớt mạng rồi quay lại (v1.1) | chrome android | `reconnecting` rồi phục hồi, không mất lượt |
| ghế bị bot tiếp quản rồi lấy lại | chrome | `take_control` thành công |

## cổng chất lượng

| cổng | ngưỡng | chặn merge? |
| --- | --- | --- |
| typecheck | 0 lỗi | có |
| lint | 0 lỗi | có |
| unit, prop và fixture | 100% xanh | có |
| coverage engine `src/game/rules.ts` | line ≥ 95%, branch ≥ 90% | có |
| coverage toàn phạm vi UI (logic thuần Node) | line ≥ 80%, branch ≥ 80% | có |
| e2e smoke | 100% | có |
| tiếp cận (axe) | 0 vi phạm serious hoặc critical | có |
| bundle | shell ≤ 300 kb JS gzip, 3d ≤ 400 kb JS gzip | có |
| i18n 5 khung hình | không tràn, không cắt | có |
| simulation 200 ván | 0 vi phạm, 100% kết thúc | chặn release |
| load 100 phòng | p95 ≤ 300 ms | chặn release |
| lighthouse hiệu năng mobile | ≥ 85 | không, chỉ cảnh báo |

### Phạm vi coverage UI (DIA-165)

`scripts/check-coverage.mjs` liệt kê phạm vi từ đĩa rồi đối chiếu báo cáo LCOV: **file trong phạm vi không xuất hiện trong báo cáo bị tính 0% và đánh trượt** — khác với coverage Node built-in vốn chỉ báo cáo file được nạp. Ngưỡng toàn phạm vi tính trọng số theo số dòng (không phải trung bình phần trăm).

- **Trong phạm vi (26 file):** toàn bộ `src/game/*.ts` (engine, bot, protocol, netClient, authClient, onlineCommands/Config/Replay/Standings, playerProfile, characters, crypto, guestId, boardGeometry, roomEntryRetry), `src/i18n.ts` + `src/i18n/**` (kể cả 3 locale), `src/shared.ts`, `src/perf/devicePerf.ts`, `src/components/screens/roomCode.ts`, `src/scene/deviceTier.ts`.
- **Ngoài phạm vi (ghi rõ):** lớp React/3D cần DOM/WebGL — `src/App.tsx`, `src/main.tsx`, `src/components/**` (trừ `roomCode.ts`), `src/hooks/**`, `src/scene/**` (trừ `deviceTier.ts`), `src/mascots/**`, `src/utils/sound.ts`. Các lớp này đã có cổng browser trong CI: smoke E2E, axe AA, i18n 5×3, online E2E trên Worker local (`test:browser`, `test:e2e:online`).
- **Test nạp phạm vi:** `engine`, `v11`, `v12`, `fixtures`, `pregame`, `roomEntryRetry`, `proto`, `roomTimers`, `perf`, `clientLogic` (16 test mới `test-unit-066…081` cho profile/authClient/i18n/standings/onlineCommands/onlineConfig/shared/devicePerf/onlineReplay/netClient).
- `onlineConfig.ts` dùng `import.meta.env?.` nên ngoài Vite (Node test) mọi giá trị mặc định tắt, không ném — hành vi trong Vite không đổi.

## danh mục test

> Danh mục này là **bản đồ id**, không phải danh sách test đã chạy. Ô id ghi `test-<tầng>-NNN` nghĩa là đã có test thật mang id đó; ô ghi `dự kiến: <tầng>-NNN` là id chưa có test, giữ chỗ cho đợt viết test kế tiếp; ô ghi `không áp dụng: <tầng>-NNN` là quyết định không viết test tự động (đo bằng công cụ ngoài repo, xem `61`). Nguồn sự thật của test đang có là ma trận truy vết sinh tự động ở cuối tài liệu; đừng đọc danh mục này như coverage. Cổng `npm run check:trace:audit` chặn CI theo hai hướng trên ô id của bảng kế hoạch và dòng văn xuôi ngoài bảng/blockquote trong **mọi** tài liệu markdown của repo (`README.md` + `docs/**/*.md`, hiện 74 file, kể cả dòng `liên kết:` của `docs/adr`): (1) mọi `test-<tầng>-NNN` được nêu phải có trong `tests/`, và cảnh báo (không chặn) khi id chỉ nằm trong comment hay dòng `ok  -` chứ không nằm trong tên test; (2) từ DIA-187, mọi placeholder `prop-`/`unit-`/`perf-`/`e2e-`/`a11y-`/`load-`/`sec-` được nêu phải đăng ký ở danh mục này bằng dòng `dự kiến:` hoặc `không áp dụng:`, và không được trỏ tới id đã có test thật (`test-<tầng>-NNN` tồn tại — placeholder cũ). Đợt rà 2026-12-25 chuyển 62 id chưa có test sang dạng dự kiến; sau khi hợp nhất với main, `test-unit-035` đã có test thật nên hai ô trả về dạng claim. Hiện trạng 2026-12-28: 141 id claim / 141 có test / 0 thiếu / 0 cảnh báo; 37 placeholder / 37 đã đăng ký / 0 placeholder cũ / 0 chưa đăng ký. Đợt cấp id 2026-12-25 cho `tests/engine.test.mjs` thăng 14 ô `dự kiến: unit-…` (`011`, `012`, `013`, `014`, `016`, `017`, `024`, `025`, `026`, `029`, `030`, `031`, `034`, `036`) thành claim thật, repoint một test `recordMatch` sang `test-unit-068` đã tồn tại, và cấp bảy id mới `test-unit-082`–`088` cho các test engine chưa từng có id; số req danh mục chưa có test giảm từ 54 còn 36. Vòng mở rộng cùng ngày thêm `docs/31` vào phạm vi và xoá hai id ma ở tài liệu đó: `test-unit-061` (`req-seat-010`, chưa từng tồn tại — `rules.ts` không chặn trùng con giáp, phần này do `test-proto-015` kiểm ở tầng room) và `test-e2e-010` (`req-seat-006`, vẫn là `dự kiến: e2e-010` ở danh mục trên nên ô test hạ về `(chưa cấp)`).

### unit

| id | nội dung | req |
| --- | --- | --- |
| test-unit-001 | guest id là uuid v4, lưu cục bộ, không gửi trong ván bot | req-prod-002 |
| test-unit-002 | hợp nhất tài khoản giữ cài đặt, lịch sử, thành tích | req-prod-004 |
| test-unit-010 | `start(k)` và `gate(k)` đúng cho mọi ghế | req-rule-002 |
| test-unit-011 | xuất quân bằng 1 hoặc 6, bắt quân, bị quân mình chặn | req-rule-005, req-rule-006, req-rule-010 |
| test-unit-012 | không đi xuyên qua quân nào; không vượt cửa | req-rule-008, req-rule-012 |
| test-unit-013 | vào đường đích từ ô cửa; vượt cửa bị từ chối | req-rule-011, req-rule-012 |
| test-unit-014 | gán nấc đích 6, 5, 4, 3 theo thứ tự vào | req-rule-013 |
| test-unit-015 | dừng tạm, hoàn tất, khoá quân; cả 4 quân hoàn tất thì kết thúc ván | req-rule-015, req-rule-016 |
| test-unit-016 | trần 2000 lượt gốc; chạm trần thì ghế dẫn đầu thắng | req-rule-017 |
| test-unit-017 | xếp hạng nhóm a và b, đồng hạng | req-rule-018 |
| dự kiến: unit-018 | số ghế theo số người, thứ tự lượt | req-rule-003, req-rule-004 |
| test-unit-019 | một hành động mỗi lần tung; xuất quân không di chuyển thêm | req-rule-007, req-rule-020 |
| test-unit-020 | ràng buộc cực đại khi tách hai xúc xắc | req-dice-006, req-dice-008 |
| test-unit-021 | không vào đường đích trong cùng phiên tung | req-dice-010 |
| test-unit-022 | không có ô an toàn: mọi ô đều bị bắt, kể cả ô xuất phát và ô cửa mọi ghế | req-rule-019 |
| dự kiến: unit-023 | số xúc xắc cố định trước ván | req-dice-002 |
| test-unit-024 | một xúc xắc: ra 6 được thêm một lần tung; ba lần 6 liên tiếp thì mất lượt | req-dice-011 |
| test-unit-030 | `apply` thuần, không i/o, không đọc đồng hồ | req-eng-001 |
| test-unit-031 | state json round-trip không mất dữ liệu | req-eng-002 |
| dự kiến: unit-032 | một `generateMoves` cho người, bot, server | req-eng-003 |
| test-unit-033 | bot `casual` đúng thứ tự ưu tiên | req-eng-007 |
| test-unit-034 | bot `smart` đúng bảng điểm | req-eng-008 |
| test-unit-035 | độ trễ bot 600–900 ms, tắt được | req-eng-009 |
| test-unit-036 | công thức `progressPoints` | req-eng-010 |
| dự kiến: unit-040 | bốn trường trạng thái ghế tách biệt | req-seat-001 |
| dự kiến: unit-041 | snapshot cộng event khôi phục đúng state | req-be-002 |
| dự kiến: unit-042 | event có `seq`, `actor`, `at`, `v`, payload | req-be-003 |
| dự kiến: unit-043 | quyết định của bot ghi event kèm lý do | req-be-005 |
| dự kiến: unit-044 | không dùng kv hoặc d1 để tra mã phòng | req-be-009 |
| dự kiến: unit-045 | phòng đóng sau retention và do bị xoá | req-be-010 |
| test-unit-046 | điều kiện tính điểm đúng sáu điều kiện | req-be-011 |
| test-unit-047 | chống cày điểm theo cặp và theo tuần | req-be-012 |
| dự kiến: unit-003 | cài đặt âm thanh, hiệu ứng và camera được lưu và áp dụng ngay | req-prod-008 |
| test-unit-025 | hai xúc xắc: xuất quân khi có 1, 6 hoặc bộ đôi; tối đa một quân mỗi lần tung | req-dice-004 |
| test-unit-026 | dùng tổng `d1 + d2` trên một quân, tiêu thụ cả hai viên | req-dice-005 |
| dự kiến: unit-027 | server tính toàn bộ chuỗi và cho biết viên nào còn dùng được | req-dice-007 |
| dự kiến: unit-028 | không có lệnh bỏ viên còn dùng; server quyết định phiên tung kết thúc | req-dice-009 |
| test-unit-029 | lượt thưởng hai xúc xắc: bộ đôi hoặc cặp 1–6, tối đa ba lần tung | req-dice-011 |
| test-unit-048 | ba lần hết giờ liên tiếp thì `controller = bot` với `botReason = timeout` | req-seat-008 |
| dự kiến: unit-051 | hợp đồng 12 module linh vật: cùng chữ ký, không phụ thuộc ngoài, `tsc --strict` sạch | req-cli-004 |
| dự kiến: unit-052 | mọi geometry của module linh vật đi qua `trackGeo` và được giải phóng khi gỡ cảnh | req-cli-005 |
| dự kiến: unit-053 | không có nước hợp lệ thì lượt kết thúc ngay, không chờ người chơi | req-rule-021 |
| test-unit-054 | `native-bot` không bao giờ là host và không có `humanStatus` | req-seat-003 |
| dự kiến: unit-055 | bảng 52 toạ độ, `startTrackIndex`, `gateTrackIndex` và 6 `finishCells` khớp 10 §2 | req-rule-001, req-rule-002 |
| dự kiến: unit-056 | 12 builder linh vật nạp theo chunk; chưa nạp xong thì trả `classic`, không vỡ cảnh | req-cli-004 |
| dự kiến: unit-057 | 12 GLB nạp được, chuẩn hoá cao 1.0, chân ở `y = 0`, tâm ở gốc | req-cli-004 |
| dự kiến: unit-058 | vật liệu `plastic_seat` được nhuộm đúng `SEAT_THEMES[seat].primary` cho cả 4 ghế | req-cli-004, req-rule-020 |
| dự kiến: unit-059 | `dispose()` một quân không phá hình học chia sẻ của quân khác | req-cli-006 |
| dự kiến: unit-060 | GLB lỗi hoặc thiếu thì rơi về builder, rồi về `classic` | req-cli-004 |
| dự kiến: unit-061 | hai ghế không thể giữ cùng một con giáp; `classic` không bị khoá | req-seat-010 |
| test-proto-015 | `ready` trùng con giáp trả `character_taken`; `ready` lại sau khi rời ghế thì nhận | req-seat-010 |
| test-unit-063 | gom nước theo ô đích (`groupMovesByDestination`): quân một đích đi ngay, quân hai đích cần chọn đích, hai cách đi về cùng đích gộp làm một | req-cli-013 |
| test-unit-065 | `fetchLeaderboard` phân biệt tắt (403), lỗi (5xx/offline/sai dữ liệu), rỗng và thành công; SSR tab xếp hạng hiện đang tải vs gợi ý cục bộ | req-prod-004, req-prod-009 |
| test-unit-066 | `characters`: `isCharacterId` + đọc/ghi localStorage an toàn với dữ liệu hỏng, storage bị chặn không ném | req-prod-008 |
| test-unit-067 | `loadPlayerProfile` khử bản ghi hỏng, kẹp wins ≤ gamesPlayed, cắt tên 24 ký tự, lịch sử tối đa 30 | req-prod-004 |
| test-unit-068 | `recordMatch`/`winRate`: ván local không cộng thống kê, commandLog thắng replay snapshot, prune theo hạn mức 8/3 | req-prod-004 |
| test-unit-069 | `savePlayerProfile`: round-trip, hết dung lượng bỏ replay giữ chỉ số, storage bị chặn không ném | req-prod-004 |
| test-unit-070 | `rebuildReplayFromCommandLog` dựng lại đúng chuỗi `apply`, log hỏng trả null, `encodeBoardSnapshot` đủ 16 ô | req-eng-006 |
| test-unit-071 | i18n: `normalizeLang`, tên mặc định đa ngôn ngữ, `createLocalizedPlayers`, `formatGameLog` đủ 7 loại | req-prod-005, req-cli-012 |
| test-unit-072 | `serverStandingsToRows` giữ hạng server, join snapshot, nhóm a/b/excluded, đồng hạng, ghế thiếu fallback | req-proto-016 |
| test-unit-073 | `buildOnlineMoveMessage`: pieceId toàn cục, die là chỉ số viên 1-based / `sum` hai viên, rollId null thành rỗng | req-proto-013 |
| test-unit-074 | `authClient`: config/restore/token cached/ws-ticket/linkGuest/delete/logout với fetch giả, lỗi mạng an toàn | req-prod-004 |
| test-unit-075 | `authClient.login`: popup bị chặn, message sai nguồn/origin/loại bị bỏ qua, hết giờ, login trùng không mở popup thứ hai | req-prod-004 |
| test-unit-076 | `onlineConfig`: ngoài Vite (Node) mọi giá trị mặc định tắt, không ném | req-cli-002 |
| test-unit-077 | `shared.ts` re-export danh mục 12 con giáp đúng một nguồn từ `game/characters` | req-cli-004 |
| test-unit-078 | `devicePerf`: nhận diện renderer phần mềm, lấy mẫu khung 20 ms, reset/stop ngoài trận | req-cli-006 |
| test-unit-079 | `fetchOnlineReplay`: 403 → forbidden, lỗi tạm thời thử lại rồi thành công, thân sai/offline → unavailable | req-eng-006 |
| test-unit-080 | `buildOnlineReplay`: từ chối sai rules_version/thiếu seed/JSON hỏng; lệch standings hoặc người thắng → verified=false | req-eng-006, req-proto-016 |
| test-unit-081 | `netClient`: lỗi terminal ngắt hẳn, lỗi resync xin snapshot, welcome kèm snapshot, reconnect có resume token, URL không token | req-proto-013, req-sec-011 |
| test-unit-082 | vòng playout giữ bất biến và luôn kết thúc: 60 ván một xúc xắc, 40 ván bot smart gặp casual hai xúc xắc, ván bốn ghế có ranking | req-eng-005, req-rule-022, req-rule-003 |
| test-unit-083 | trần lượt gốc: lượt gốc thứ 2000 kết thúc ván thay vì phát lượt thưởng (một xúc xắc ra 6, hai xúc xắc bộ đôi), lượt kề trước vẫn được thưởng | req-rule-017, req-dice-011 |
| test-unit-084 | `assertInvariants` bắt inv-10, inv-11, inv-12 và các trường stale STABLE/TRACK, inv-01, inv-09, inv-14 `lastDice` theo ghế | req-eng-005 |
| test-unit-085 | hai xúc xắc bộ đôi: `legalChains` giữ các chuỗi đuôi khác nhau cùng một nước đầu, `legalMoves` khử trùng nước đầu | req-dice-006, req-dice-008 |
| test-unit-086 | `computeCaptureProbability` khớp đúng xác suất tới ô và xác suất xuất quân cho một xúc xắc lẫn hai xúc xắc | req-eng-008 |
| test-unit-087 | `getStandings` tiêu thụ thẳng `state.ranking` với cờ đồng hạng, ghế forfeited và ghế bị loại | req-rule-017, req-rule-018 |
| test-unit-088 | replay từ command log khớp `replayGame` và giữ tương thích bản lưu cũ | req-eng-006 |
| dự kiến: unit-089 | không đáp lên quân cùng phe | req-rule-009 |
| test-unit-090 | hợp đồng stack client thật (`package.json`, `tsconfig.json` strict, `oxlint`, script node test, không r3f/gsap/zustand/i18next/vitest/`packages/rules`), tài liệu active và adr-0049 khớp bot main thread | req-cli-001 |

### property

| id | tính chất | req |
| --- | --- | --- |
| test-prop-001 | mỗi ô vòng ngoài tối đa một quân | req-rule-001 |
| dự kiến: prop-002 | không nước đi nào đi xuyên qua quân | req-rule-008 |
| test-prop-003 | không vượt nhau trong đường đích | req-rule-014 |
| test-prop-004 | xúc xắc trong [1,6] và phân phối đều | req-dice-001 |
| dự kiến: prop-005 | không tồn tại trạng thái treo lượt | req-rule-022 |
| test-prop-006 | `seq` tăng đúng bằng số event | req-eng-004 |
| test-prop-008 | replay cho cùng state hash; `matchended` đúng một lần | req-eng-006 |

### simulation

| id | nội dung | ngưỡng |
| --- | --- | --- |
| test-sim-001 | 200 ván `casual` 4 ghế | 100% kết thúc, 0 vi phạm bất biến, `turnCount ≤ 2000` |
| test-sim-002 | 1000 ván 1 `smart` và 3 `casual` mỗi chế độ 1/2 xúc xắc, seed cố định, ghế `smart` luân phiên 250 ván mỗi vị trí | tỷ lệ thắng `smart` trong 35–55% (mục tiêu 40%, adr-0038); thêm dải `finished.smartWinPct`: hai xúc xắc 35–55%, một xúc xắc 30–55% (adr-0051); báo cáo histogram độ dài p50/p75/p95, lượt bị chặn (`blockedTurns`/`blockedRolls`), captures, tách ván tự kết thúc với `turn_cap`, tỷ lệ thắng theo ghế và `leaderAtTurn` cho N = 800/1200/1600 (DIA-191) trong json |
| test-sim-003 | thởi gian chọn nước bot `chooseBotChain` trong simulation (không tính delay 600–900 ms) | p95 ≤ 5 ms cho cả nước `smart` lẫn toàn bộ bot ở cả hai chế độ xúc xắc; đo bằng `performance.now()` và lưu số liệu vào json |

### protocol

| id | nội dung | req |
| --- | --- | --- |
| test-proto-001 | json có `type` và `v`, field lạ bị bỏ qua | req-proto-001 |
| test-proto-002 | `hello` và `welcome` đúng schema, cấp resume token; guest id không phải bằng chứng sở hữu | req-prod-003, req-proto-002 |
| test-proto-003 | `rulesVersion` lệch bị từ chối | req-proto-003 |
| test-proto-004 | `create` và `join` trả đúng mã lỗi | req-proto-004 |
| test-proto-005 | lệnh mang `controllerEpoch` cũ bị từ chối | req-proto-008, req-seat-002 |
| test-proto-006 | reconnect bằng token nhận snapshot khớp | req-proto-007 |
| test-proto-007 | thiếu `seq` thì yêu cầu snapshot | req-proto-005 |
| test-proto-008 | snapshot đủ trường | req-proto-006 |
| test-proto-009 | `rollId` cũ bị từ chối | req-proto-009 |
| test-proto-010 | bảng mã lỗi đầy đủ, không lộ dữ liệu cá nhân | req-proto-011 |
| test-proto-011 | token mới đóng kết nối cũ | req-proto-012 |
| test-proto-012 | gửi lại cùng `cmdId` không áp dụng hai lần | req-proto-013 |
| test-proto-014 | deadline do server phát, client không tự đếm | req-seat-005 |

### end to end

| id | nội dung | req |
| --- | --- | --- |
| test-e2e-001 | ván bot đầu tiên không cần tài khoản | req-cli-001 |
| dự kiến: e2e-002 | một do mỗi phòng, xử lý tuần tự; bot lấp ghế trống trước khi bắt đầu; tạo phòng và chia sẻ mã | req-be-001, req-prod-010, req-prod-011 |
| test-e2e-003 | hướng dẫn nhập môn 3 bước ở lần chơi đầu, thông tin dữ liệu khách (và nút liên kết khi bật online), mở luật rồi Escape về lại hướng dẫn, lưu trạng thái không hiện lại sau tải lại, mở lại từ Cài đặt | req-prod-007, req-prod-009 |
| test-e2e-004 | đánh dấu nước hợp lệ, đi một chạm (quân một đích đi ngay khi chạm), nước sai có lý do | req-cli-013 |
| test-e2e-005 | bot và tại chỗ chạy offline sau lần tải đầu: sau lần tải đầu, service worker đã precache shell và runtime-cache 3 chunk 3D + GLB, chơi được ván bot khi ngắt mạng | req-cli-017 |
| test-e2e-006 | khoá camera về mặc định, chặn xoay và zoom | req-cli-003 |
| test-e2e-007 | hiển thị bốn trạng thái kết nối; deadline lượt do server đặt | req-be-006, req-cli-015 |
| test-e2e-008 | 45 giây disconnected, 60 giây bot tiếp quản (`tests/roomTimers.test.mjs`, đồng hồ giả) | req-seat-004, req-be-007 |
| test-e2e-009 | `take_control` trả quyền từ lần tung kế tiếp (`tests/roomTimers.test.mjs`) | req-seat-007, req-cli-016 |
| dự kiến: e2e-010 | rời trận, xếp cuối | req-seat-006 |
| dự kiến: e2e-011 | chuyển host khi host rời | req-seat-009 |
| dự kiến: e2e-012 | đi quân một chạm, không hỏi xác nhận; quân nhiều đích chọn bằng vòng sáng ô đích | req-cli-014 |
| test-e2e-013 | replay dựng lại đúng `matchended` — **v1.2 theo adr-0042** (v1.1 chỉ kiểm replay ở tầng engine) | req-eng-006, req-be-004 |
| dự kiến: e2e-014 | deploy pages và worker | req-ops-002, req-ops-003 |
| dự kiến: e2e-015 | rollback không mất ván đang chơi | req-ops-005 |
| test-e2e-016 | tạo phòng online, WebSocket mở và vào lobby | req-be-001, req-proto-002 |
| test-e2e-017 | tham gia phòng bằng mã từ client thứ hai | req-be-002, req-proto-004 |
| test-e2e-027 | phòng online: chủ phòng (ghế 0) tung, xúc xắc 3d lăn rồi dừng (`data-dice-rolling` qua MutationObserver, chờ 20 s) và tiếng lắc phát (oscillator Web Audio ≥ 4, adr-0046) | r-adr-0046 |
| test-e2e-028 | ping không đổi trạng thái vẫn đặt lại (re-arm) ô alarm duy nhất của Room DO, lần đặt sau phải ở tương lai | req-be-007, req-seat-004 |
| test-e2e-031 | hai người thật vào ván, ghế sau rời qua menu tạm → `remaining_human_wins`, ghế còn lại thấy đúng bảng hạng của `matchended` (hạng 1/2, nhãn bỏ cuộc, bot bị loại), không có nút chơi lại và bấm "Xem lại" mở được replay archive của ván | req-proto-016, req-seat-011, ac-31, r-adr-0042 |
| test-e2e-032 | ép mất WebGL context giữa ván bot → bàn 2d `BoardFallback` thay thế, tung và đi được, nút thử lại 3d dựng lại cảnh | req-cli-018, ac-32 |
| test-e2e-036 | tab xếp hạng: lỗi 500 hiện thông báo + nút thử lại (không phải "chưa có người chơi"), thử lại sau khi server hồi phục hiện dữ liệu, 403 hiện thông báo tắt, 200 rỗng hiện trạng thái rỗng | req-prod-004, req-prod-009 |

### security

| id | nội dung | req |
| --- | --- | --- |
| test-sec-001 | không secret trong `dist/` | req-sec-001, req-cli-002 |
| test-sec-002 | origin sai bị từ chối | req-sec-002 |
| test-sec-003 | csp không `unsafe-eval` | req-sec-003 |
| test-sec-004 | resume token không lộ trong url, chat hay log | req-sec-011 |
| test-sec-005 | chat và tên hiển thị được làm sạch | req-sec-004 |
| test-sec-006 | rate limit chat và báo cáo | req-sec-006, req-proto-010 |
| dự kiến: sec-007 | log không chứa dữ liệu cá nhân hay ip thô | req-sec-007 |
| test-sec-008 | xoá tài khoản trong 30 ngày | req-sec-008 |
| test-sec-009 | danh mục dữ liệu cá nhân đúng | req-sec-009 |
| test-sec-010 | dò mã phòng bị chặn, không tạo dữ liệu rác | req-sec-010 |
| test-sec-011 | client không gửi và không quyết định xúc xắc | req-sec-012 |
| test-sec-036 | module entry của worker chỉ export handler/class DO; hằng số nằm ở module khác (`limits.ts`) để workerd không lỗi "Incorrect type for map entry" | req-be-001 |
| test-sec-037 | nới lỏng rate-limit chỉ dev/E2E: `E2E_RATE_LIMIT_RELAXED` vô hiệu nếu thiếu `ALLOW_LOCALHOST_ORIGINS`; trần production giữ nguyên, shard relaxed nhân trần ×10 không đổi cửa sổ | req-sec-005, req-sec-002 |

### tiếp cận, i18n, hiệu năng, tải

| id | nội dung | req |
| --- | --- | --- |
| test-a11y-001 | axe 0 serious hoặc critical; 44 px; 16 px; tương phản | req-cli-008, req-prod-006 |
| dự kiến: a11y-003 | reduced motion, âm thanh tắt mặc định | req-cli-009 |
| dự kiến: a11y-004 | biểu tượng khác nhau cả màu và hình | req-cli-010 |
| test-i18n-001 | vi, en, ru đủ key, không hard-code | req-cli-011, req-prod-005 |
| test-i18n-002 | 5 khung hình không tràn, không cắt | req-cli-012 |
| không áp dụng: perf-001 | độ trễ event p95 ≤ 300 ms — đo k6 ngoài repo (p95 19 ms, 100 phòng; `61` exempt-001), không viết test tự động trong repo | req-ops-007 |
| test-perf-002 | bundle shell, 3d và mô hình trong ngân sách; precache PWA ≤ 1,5 MB, không `.woff`/3 chunk 3D lazy, route runtime khớp GLB có query (DIA-186); draw call ≤ 160; ci chạy đủ bước | req-cli-006, req-ops-001, req-ops-008 |
| test-perf-003 | cảnh báo SLO theo 41: mỗi rule có SLI, ngưỡng, cửa sổ, người nhận, runbook, thời gian phản hồi và khớp `config/slo-alerts.json`; dây nối `scripts/monitor-slo.mjs`, `workers/room/sloMetrics.ts`, migration `0005` và lịch `slo-monitor.yml`; dẫn xuất `offsite_backup_age_hours` từ trang run `success` của `d1-backup.yml` (rule thứ bảy `p2-d1-backup-freshness`) | req-ops-004 |
| test-perf-004 | kiểm chứng a-001..a-005 bằng dữ liệu: `scripts/measure-room-cost.mjs` đo rows written/khung trên `RoomDurableObject` thật, tính ngân sách gói miễn phí từ `config/free-plan-limits.json`, đối chiếu `reports/room-cost-2026-12-26.json` và trạng thái trong `docs/61`; a-002 đối chiếu snapshot thiết bị, a-003 45 + 60 = 105 s | req-ops-006 |
| dự kiến: load-005 | 100 phòng đồng thời | req-be-008 |
| dự kiến: load-004 | rate limit 20 lần vào phòng mỗi 10 phút, 5 tin chat mỗi 10 giây | req-sec-005 |

## client

| lớp | công cụ | phạm vi |
| --- | --- | --- |
| unit | script node (`node tests/*.test.mjs` với `node:assert/strict` + `check()`, chạy qua `npm test` và `scripts/check-coverage.mjs`) | luật engine, tiện ích client (`playerProfile`, `onlineCommands`, `netClient` mock, `onlineConfig`), định dạng số và ngày, hợp đồng stack |
| component / ssr | `tsx --test` (`tests/standings.test.tsx`) và playwright | bảng hạng/kết quả SSR; hud, modal và trạng thái lỗi kiểm qua e2e/a11y trong trình duyệt thật |
| e2e | `@playwright/test` | bot, tại chỗ, phòng online, reconnect, `take_control` |
| visual | `@playwright/test` (đo kích thước khung và chụp màn khi fail) | 5 khung hình × 3 ngôn ngữ (test-i18n-002) |
| hiệu năng | `measure:perf` (proxy TTI/tương phản trong CI), `check:perf-snapshots` (snapshot máy thật) và HUD `?perf=1` | ngân sách ở 21 và 22; lighthouse CI chưa nối (nằm ở mục chờ hạ tầng ngoài ở đầu tài liệu) |
| tiếp cận | `@axe-core/playwright` | 0 vi phạm mức serious hoặc critical (test-a11y-001) |

khung hình kiểm: 360×640, 390×844, 412×915 (dọc) và 640×360, 844×390 (ngang); ngôn ngữ: vi, en, ru.

## release gate

Đối chiếu trực tiếp với `.github/workflows/ci.yml` (DIA-167): mục **tự động** chạy trên mọi push/PR `main`, mục **chạy tay** không nằm trong CI thì ghi rõ để không tick nhầm.

| mục | nguồn | trạng thái CI |
| --- | --- | --- |
| `typecheck` (tsc) và `lint` (oxlint độc lập, 0 lỗi/0 cảnh báo — DIA-164), `test`, `test:v11`, `test:proto`, `test:v12`, `test:fixtures`, `test:standings`, `test:coverage` (toàn phạm vi UI — DIA-165) | job `verify` | tự động |
| `npm run build` + `npm run check:bundles` (ngân sách `docs/22`, gồm precache PWA ≤ 1,5 MB — DIA-186) | job `verify`, trước scan | tự động |
| `npm run check:perf-snapshots` (snapshot thiết bị thật trong `reports/pc-002-*.json`: draw call ≤ 160, tam giác ≤ 150 k, sàn fps; chấm snapshot mới nhất mỗi thiết bị — DIA-85) | job `verify`, sau `check:bundles` | tự động |
| `npm run test:sec` + `scripts/scan-secrets.mjs` (fail nếu thiếu `dist/`) và `gitleaks detect --no-git --redact` | job `verify`, **sau build** | tự động |
| `npm run check:trace` | job `verify` | tự động |
| `npm run test:browser` (smoke, axe AA, i18n 5×3; upload artifact khi fail) | job `verify` | tự động |
| `npm run test:e2e:online` trên Worker local (v1.1 + v1.2, gồm `test-e2e-031`) | job `verify` | tự động |
| `simulation` 200 ván + 1000 ván `smart`/`casual` trên đúng commit phát hành | job `simulation` | tự động |
| deploy GitHub Pages (`actions/deploy-pages`, kèm `dist/404.html`) | job `deploy` (push `main`) | tự động |
| deploy Worker + migration D1 từ Infisical OIDC | job `deploy-worker` (`workflow_dispatch`, duyệt `production`) | thủ công |
| không ADR `open` được bật; `proposed` chỉ sau cờ, mặc định tắt | kiểm tay (ADR-0029 / DIA-139 đang chờ owner) | chạy tay |
| load 100 phòng p95 ≤ 300 ms (`npm run load:online`, bằng chứng v1.1 `k6` prod) | không có job k6 trong CI | chạy tay |
| Lighthouse mobile ≥ 85, đo FPS thiết bị thật, visual screenshot 5×3 | `measure:perf` chỉ mang tính thông tin; phép đo tay trên máy thật vẫn chạy tay, còn snapshot đo được thì `check:perf-snapshots` gate trong CI | chạy tay |

Ngoài bảng trên, `.github/workflows/slo-monitor.yml` chạy **định kỳ 5 phút trên `main`** (không phải trên mọi push/PR): đánh giá cả 6 rule trong `config/slo-alerts.json` bằng `scripts/monitor-slo.mjs` từ `slo_samples` (migration `0005`, ghi gộp bởi `workers/room/sloMetrics.ts`) và mở/cập nhật/đóng GitHub issue có runbook khi vượt ngưỡng (DIA-129); chi tiết định nghĩa SLI và hạn chế ở `docs/41`.

- [x] replay dựng lại khớp `matchended`: ở tầng engine (`command-log replay` trong `tests/engine.test.mjs`) và đầu-cuối online (`test-e2e-013`, `test-e2e-031`, `test-unit-064`; endpoint participant-gated qua `Authorization` + `participant_token_hash`, cờ `PUBLIC_REPLAY_ENABLED = "true"`, archive 30 ngày).
- [ ] mọi dòng **tự động** ở bảng trên xanh trên commit sẽ phát hành, và các mục **chạy tay** đã được đối chiếu riêng.
- [ ] i18n 5 khung hình nhân 3 ngôn ngữ.
- [ ] bundle và draw call trong ngân sách.
- [ ] hàng đợi báo cáo dưới 50 trước khi mở chat.
- [x] rollback frontend đã diễn tập trong 30 ngày gần nhất (`rehearse:rollback`, 2026-12-21).
- [x] rollback worker / time travel d1 / cờ `online` đã diễn tập trên prod (`reports/prod-rollback-drill.json`, 2026-12-21).
- [x] cờ `chat`/`leaderboard` và ván đang chơi qua rollback sang mã khác đã diễn tập trên prod (`reports/prod-flags-continuity.json`, 2026-12-21); bản sao d1 ngoài là artifact GitHub Actions mã hoá age, giữ 30 ngày (xem 33/41).
- [x] backup D1 mã hóa age từ artifact production đã giải mã và restore vào Wrangler D1 local; 14 bảng, integrity `ok`, RTO `239853 ms` (`reports/restore-rehearsal-51568974628.json`).
- [x] diễn tập restore remote trên D1 scratch mới tạo: integrity `ok`, schema khớp production, row counts khớp (`rowCountDeltas={}`), RTO `102586 ms`, scratch đã xóa và xác minh không còn, `cleanup.errors=[]`; production chỉ đọc đối chiếu, không nạp dump vào production (`reports/restore-rehearsal-51568974628-remote.json`).

## ma trận thiết bị

| thiết bị | hệ điều hành và trình duyệt | mức chất lượng 3d | trạng thái |
| --- | --- | --- | --- |
| điện thoại tầm thấp android — Samsung Galaxy S10+ (tham chiếu sàn 30 fps) | android 12, chrome | cao (đo pc-002 2026-12-23) | bắt buộc |
| iphone đời cũ | ios 16, safari | vừa | bắt buộc |
| iphone 17 pro max (tham chiếu chính, cổng 60 fps ở 41 pc-002) | ios 26, safari | cao | bắt buộc |
| máy tính để bàn | chrome và firefox | cao | bắt buộc |
| máy tính bảng | android, chrome | vừa | nên có |

Samsung Galaxy S10+ (Android 12, Chrome) là thiết bị tầm thấp tham chiếu: `pc-002` build `aabe6853075f` đạt 16/16 GLB, 109 draw call ≤ 160 và 59,88 fps ≥ 30 ở mức chất lượng `cao` (`reports/pc-002-mid-range-android-2026-12-23-run4.json`); `risk-002` đóng ngày 2026-12-24 và `a-002` được xác nhận.

## ma trận truy vết

*sinh từ tag trong test (rule id trong tên test) qua `npm run gen:trace`, không điền tay; cột `kết quả` chỉ nhận `pass (CI)` khi có id `test-*` chạy được.*

<!-- TRACE:START -->
| req | ac | luật | module | test | kết quả |
| --- | --- | --- | --- | --- | --- |
| — | — | r-adr-0046 | `src/hooks/useOnlineRoom.ts` | — | tag trong mã nguồn (chưa có test) |
| — | — | r-adr-0029 | `src/game/roomEntryRetry.ts` | — | tag trong mã nguồn (chưa có test) |
| req-be-001, req-proto-002 | — | — | `src/hooks/useOnlineRoom.ts` | — | tag trong mã nguồn (chưa có test) |
| req-be-003 | — | — | `—` | — | chưa có test |
| req-be-005 | — | — | `—` | — | chưa có test |
| req-be-008 | — | — | `—` | — | chưa có test |
| req-be-010 | — | — | `—` | — | chưa có test |
| req-cli-004 | — | r-adr-0037 | `public/assets/zodiac` | — | tag trong mã nguồn (chưa có test) |
| req-cli-005 | — | — | `—` | — | chưa có test |
| req-cli-009 | — | — | `—` | — | chưa có test |
| req-cli-010 | — | — | `—` | — | chưa có test |
| req-cli-012, req-prod-005 | ac-05 | — | `src/i18n.ts` | — | tag trong mã nguồn (chưa có test) |
| req-cli-014 | — | — | `—` | — | chưa có test |
| req-cli-018 | ac-32 | — | `src/components/BoardFallback.tsx` | — | tag trong mã nguồn (chưa có test) |
| req-dice-001 | — | — | `src/game/rules.ts` | — | tag trong mã nguồn (chưa có test) |
| req-dice-001, req-eng-004 | — | — | `src/game/rules.ts` | — | tag trong mã nguồn (chưa có test) |
| req-dice-002 | — | — | `—` | — | chưa có test |
| req-dice-007 | — | — | `—` | — | chưa có test |
| req-dice-009 | — | — | `—` | — | chưa có test |
| req-eng-003 | — | — | `—` | — | chưa có test |
| req-eng-009 | — | — | `tests/bot.test.mjs` | — | tag trong mã nguồn (chưa có test) |
| req-ops-001 | — | — | `—` | — | chưa có test |
| req-ops-003 | — | — | `—` | — | chưa có test |
| req-ops-008 | ac-28 | r-adr-0037 | `public/assets/zodiac` | — | tag trong mã nguồn (chưa có test) |
| req-ops-008 | — | — | `—` | — | chưa có test |
| req-prod-005, req-cli-011 | — | — | `src/game/guestId.ts` | — | tag trong mã nguồn (chưa có test) |
| req-prod-005, req-prod-010 | — | — | `src/game/guestId.ts` | — | tag trong mã nguồn (chưa có test) |
| req-prod-010 | — | — | `—` | — | chưa có test |
| req-prod-011 | — | — | `src/game/guestId.ts` | — | tag trong mã nguồn (chưa có test) |
| req-prod-011 | — | r-adr-0024 | `src/game/guestId.ts` | — | tag trong mã nguồn (chưa có test) |
| req-prod-011 | — | — | `—` | — | chưa có test |
| req-proto-008, req-proto-009, req-seat-002 | ac-22 | — | `src/game/rules.ts` | — | tag trong mã nguồn (chưa có test) |
| req-proto-016 | — | — | `src/hooks/useOnlineRoom.ts` | — | tag trong mã nguồn (chưa có test) |
| req-proto-016 | — | — | `src/game/onlineStandings.ts` | — | tag trong mã nguồn (chưa có test) |
| req-proto-016, req-seat-011 | ac-31 | — | `src/components/GameModals.tsx` | — | tag trong mã nguồn (chưa có test) |
| req-rule-004 | — | — | `—` | — | chưa có test |
| req-rule-009 | — | — | `—` | — | chưa có test |
| req-rule-011 | — | — | `—` | — | chưa có test |
| req-rule-016, req-rule-018 | ac-16 | — | `src/components/GameModals.tsx` | — | tag trong mã nguồn (chưa có test) |
| req-rule-017 | ac-17 | — | `src/components/GameModals.tsx` | — | tag trong mã nguồn (chưa có test) |
| req-rule-017, req-rule-018 | ac-17, ac-18 | — | `src/components/GameModals.tsx` | — | tag trong mã nguồn (chưa có test) |
| req-rule-018 | ac-18 | — | `src/components/GameModals.tsx` | — | tag trong mã nguồn (chưa có test) |
| req-rule-021 | — | — | `—` | — | chưa có test |
| req-seat-001 | — | — | `—` | — | chưa có test |
| req-seat-005 | — | — | `—` | — | chưa có test |
| req-seat-006 | — | — | `—` | — | chưa có test |
| req-seat-006, req-rule-004 | — | — | `src/game/rules.ts` | — | tag trong mã nguồn (chưa có test) |
| req-seat-006, req-rule-018 | ac-18 | — | `src/game/rules.ts` | — | tag trong mã nguồn (chưa có test) |
| req-seat-006, req-rule-018 | — | — | `src/game/rules.ts` | — | tag trong mã nguồn (chưa có test) |
| req-seat-008 | — | — | `src/game/rules.ts` | — | tag trong mã nguồn (chưa có test) |
| req-seat-009 | — | — | `—` | — | chưa có test |
| req-cli-008, req-prod-006 | ac-06 | — | `src/App.tsx` | test-a11y-001 | pass (CI) |
| req-cli-001, req-prod-001 | ac-01 | — | `src/App.tsx` | test-e2e-001 | pass (CI) |
| req-prod-007, req-prod-009 | — | — | `src/App.tsx` | test-e2e-003 | pass (CI) |
| req-cli-013 | — | — | `src/App.tsx` | test-e2e-004 | pass (CI) |
| req-cli-017 | — | — | `src/App.tsx` | test-e2e-005 | pass (CI) |
| req-cli-003 | ac-07 | — | `src/App.tsx` | test-e2e-006 | pass (CI) |
| req-be-006 | — | — | `src/hooks/useOnlineRoom.ts` | test-e2e-007 | pass (CI) |
| req-seat-004, req-be-007 | ac-23 | — | `workers/room/core.ts` | test-e2e-008 | pass (CI) |
| req-seat-007, req-cli-016 | ac-24 | — | `workers/room/core.ts` | test-e2e-009 | pass (CI) |
| req-eng-006, req-be-004 | ac-27 | — | `workers/room/auth.ts` | test-e2e-013 | pass (CI) |
| req-be-001, req-proto-002 | — | — | `src/hooks/useOnlineRoom.ts` | test-e2e-016 | pass (CI) |
| req-be-002, req-proto-004 | — | — | `src/hooks/useOnlineRoom.ts` | test-e2e-017 | pass (CI) |
| req-seat-004, req-be-007 | ac-23 | — | `workers/room/core.ts` | test-e2e-018 | pass (CI) |
| req-be-007 | ac-23 | — | `workers/room/core.ts` | test-e2e-019 | pass (CI) |
| req-sec-005, req-be-007 | — | — | `workers/room/core.ts` | test-e2e-020 | pass (CI) |
| req-seat-004, req-be-007 | ac-23 | — | `src/hooks/useOnlineRoom.ts` | test-e2e-021 | pass (CI) |
| req-be-007 | — | — | `workers/room/core.ts` | test-e2e-022 | pass (CI) |
| req-prod-004, req-prod-009 | — | r-adr-0008 | `src/components/AccountModal.tsx` | test-e2e-023 | pass (CI) |
| req-sec-008 | — | — | `src/components/AccountModal.tsx` | test-e2e-024 | pass (CI) |
| req-sec-008 | — | — | `src/components/AccountModal.tsx` | test-e2e-025 | pass (CI) |
| req-sec-008 | — | — | `src/components/AccountModal.tsx` | test-e2e-026 | pass (CI) |
| — | — | r-adr-0046 | `src/hooks/useOnlineRoom.ts` | test-e2e-027 | pass (CI) |
| req-be-007, req-seat-004 | — | — | `workers/room/core.ts` | test-e2e-028 | pass (CI) |
| req-be-007, req-seat-004 | — | — | `workers/room/core.ts` | test-e2e-029 | pass (CI) |
| req-be-007, req-seat-004 | — | — | `workers/room/core.ts` | test-e2e-030 | pass (CI) |
| req-proto-016, req-seat-011 | ac-31 | — | `src/components/GameModals.tsx` | test-e2e-031 | pass (CI) |
| req-cli-018 | ac-32 | — | `src/components/BoardFallback.tsx` | test-e2e-032 | pass (CI) |
| req-be-007, req-sec-005 | — | — | `workers/room/core.ts` | test-e2e-033 | pass (CI) |
| req-cli-002, req-ops-002 | — | — | `src/App.tsx` | test-e2e-034 | pass (CI) |
| req-be-007, req-sec-006 | — | — | `workers/room/core.ts` | test-e2e-035 | pass (CI) |
| req-prod-004, req-prod-009 | — | — | `src/components/AccountModal.tsx` | test-e2e-036 | pass (CI) |
| req-be-007, req-seat-004 | — | — | `workers/room/core.ts` | test-e2e-037 | pass (CI) |
| req-be-007 | — | — | `workers/room/core.ts` | test-e2e-038 | pass (CI) |
| req-be-007 | — | — | `workers/room/core.ts` | test-e2e-039 | pass (CI) |
| req-cli-011, req-prod-005 | — | — | `src/i18n.ts` | test-i18n-001 | pass (CI) |
| req-cli-012 | — | — | `src/i18n.ts` | test-i18n-002 | pass (CI) |
| req-cli-006 | — | — | `src/perf/devicePerf.ts, src/perf/qualityGovernor.ts, src/scene/deviceTier.ts, tests/perf.test.mjs` | test-perf-002 | pass (CI) |
| req-ops-004 | — | — | `config/slo-alerts.json, scripts/monitor-slo.mjs, workers/room/coreRoom.ts, workers/room/sloMetrics.ts` | test-perf-003 | pass (CI) |
| req-ops-006 | — | — | `tests/assumptions.test.mjs` | test-perf-004 | pass (CI) |
| req-rule-001 | ac-08 | — | `src/game/rules.ts` | test-prop-001 | pass (CI) |
| req-rule-014 | ac-15 | — | `src/game/rules.ts` | test-prop-003 | pass (CI) |
| req-dice-001 | — | — | `src/game/bot.ts` | test-prop-004 | pass (CI) |
| req-eng-004 | — | — | `src/game/rules.ts` | test-prop-006 | pass (CI) |
| req-eng-006 | — | — | `src/game/rules.ts` | test-prop-008 | pass (CI) |
| req-proto-001 | — | — | `src/game/protocol.ts` | test-proto-000 | pass (CI) |
| req-proto-001 | — | — | `src/game/protocol.ts` | test-proto-001 | pass (CI) |
| req-proto-002, req-proto-003, req-proto-004, req-sec-010 | — | — | `src/game/protocol.ts` | test-proto-002 | pass (CI) |
| req-proto-005, req-proto-006, req-proto-008, req-proto-009, req-proto-012, req-proto-013, req-seat-002, req-seat-004 | — | — | `src/game/protocol.ts` | test-proto-005 | pass (CI) |
| req-prod-003, req-proto-007 | ac-25 | — | `src/game/protocol.ts` | test-proto-006 | pass (CI) |
| req-proto-007, req-proto-011 | — | — | `src/game/protocol.ts` | test-proto-007 | pass (CI) |
| req-proto-010 | — | — | `src/game/protocol.ts` | test-proto-010 | pass (CI) |
| req-proto-013 | — | — | `src/game/protocol.ts` | test-proto-012 | pass (CI) |
| req-proto-013 | — | — | `src/game/protocol.ts` | test-proto-014 | pass (CI) |
| req-seat-010 | — | — | `src/game/protocol.ts` | test-proto-015 | pass (CI) |
| req-proto-015, req-proto-006 | — | — | `src/game/protocol.ts` | test-proto-016 | pass (CI) |
| req-proto-015 | — | — | `src/game/protocol.ts` | test-proto-017 | pass (CI) |
| req-proto-015 | — | — | `src/game/protocol.ts` | test-proto-018 | pass (CI) |
| req-proto-015, req-proto-006 | — | — | `src/game/protocol.ts` | test-proto-019 | pass (CI) |
| req-proto-013 | — | — | `src/game/protocol.ts` | test-proto-020 | pass (CI) |
| req-proto-015 | — | — | `src/game/protocol.ts` | test-proto-021 | pass (CI) |
| req-sec-001, req-cli-002 | — | — | `workers/room/security.ts` | test-sec-001 | pass (CI) |
| req-sec-002 | — | — | `workers/room/security.ts` | test-sec-002 | pass (CI) |
| req-sec-003 | — | — | `workers/room/security.ts` | test-sec-003 | pass (CI) |
| req-prod-003, req-sec-004, req-sec-011 | — | — | `workers/room/security.ts` | test-sec-004 | pass (CI) |
| req-sec-005, req-sec-006, req-proto-010 | — | — | `workers/room/security.ts` | test-sec-005 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-008 | pass (CI) |
| req-sec-007, req-sec-009 | — | — | `workers/room/security.ts` | test-sec-009 | pass (CI) |
| req-sec-010 | — | — | `workers/room/security.ts` | test-sec-010 | pass (CI) |
| req-sec-012 | — | — | `workers/room/security.ts` | test-sec-011 | pass (CI) |
| req-ops-005 | — | — | `workers/room/security.ts` | test-sec-012 | pass (CI) |
| req-sec-005 | — | — | `workers/room/security.ts` | test-sec-013 | pass (CI) |
| — | — | r-adr-0008 | `workers/room/security.ts` | test-sec-014 | pass (CI) |
| req-sec-005, req-sec-007 | — | — | `workers/room/security.ts` | test-sec-015 | pass (CI) |
| req-sec-011, req-be-004 | — | r-adr-0042 | `workers/room/security.ts` | test-sec-016 | pass (CI) |
| — | — | r-adr-0008 | `workers/room/security.ts` | test-sec-017 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-018 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-019 | pass (CI) |
| — | — | r-adr-0008 | `workers/room/auth.ts` | test-sec-020 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-021 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-022 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-023 | pass (CI) |
| req-sec-002 | — | — | `workers/room/security.ts` | test-sec-024 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-025 | pass (CI) |
| req-sec-002 | — | — | `workers/room/security.ts` | test-sec-026 | pass (CI) |
| req-sec-002, req-be-009 | — | — | `workers/room/security.ts` | test-sec-027 | pass (CI) |
| req-sec-002, req-sec-010, req-be-009 | — | — | `workers/room/security.ts` | test-sec-028 | pass (CI) |
| req-sec-002 | — | — | `workers/room/security.ts` | test-sec-029 | pass (CI) |
| req-sec-002, req-be-009 | — | — | `workers/room/security.ts` | test-sec-030 | pass (CI) |
| req-sec-005, req-sec-007, req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-031 | pass (CI) |
| req-sec-002, req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-032 | pass (CI) |
| req-sec-001, req-sec-003, req-cli-002 | — | — | `workers/room/security.ts` | test-sec-033 | pass (CI) |
| req-be-004 | — | r-adr-0042 | `workers/room/auth.ts` | test-sec-034 | pass (CI) |
| req-ops-007 | — | r-adr-0008 | `workers/room/auth.ts` | test-sec-035 | pass (CI) |
| req-be-001 | — | — | `workers/room/security.ts` | test-sec-036 | pass (CI) |
| req-sec-005, req-sec-002 | — | — | `workers/room/security.ts` | test-sec-037 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-038 | pass (CI) |
| req-sec-005, req-sec-006 | — | — | `workers/room/security.ts` | test-sec-039 | pass (CI) |
| req-sec-004, req-sec-006 | — | — | `workers/room/security.ts` | test-sec-040 | pass (CI) |
| req-sec-006 | — | — | `workers/room/security.ts` | test-sec-041 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-sec-047 | pass (CI) |
| req-eng-005 | — | — | `src/game/bot.ts` | test-sim-001 | pass (CI) |
| — | — | r-adr-0038, r-adr-0041 | `src/game/bot.ts` | test-sim-002 | pass (CI) |
| — | — | r-adr-0049 | `src/game/bot.ts` | test-sim-003 | pass (CI) |
| req-prod-002 | ac-02 | — | `src/game/guestId.ts` | test-unit-001 | pass (CI) |
| req-prod-004 | ac-04 | — | `workers/room/auth.ts` | test-unit-002 | pass (CI) |
| req-rule-002 | ac-09 | — | `src/game/rules.ts` | test-unit-010 | pass (CI) |
| req-dice-011, req-rule-005, req-rule-006, req-rule-010 | ac-10, ac-12 | — | `src/game/rules.ts` | test-unit-011 | pass (CI) |
| req-rule-008, req-rule-012 | ac-11, ac-13 | — | `src/game/rules.ts` | test-unit-012 | pass (CI) |
| req-rule-012, req-rule-013, req-dice-010 | ac-13, ac-14, ac-21 | — | `src/game/rules.ts` | test-unit-013 | pass (CI) |
| req-rule-013, req-rule-014, req-dice-006 | ac-14 | — | `src/game/rules.ts` | test-unit-014 | pass (CI) |
| req-rule-015, req-rule-016 | ac-16 | — | `src/game/rules.ts` | test-unit-015 | pass (CI) |
| req-rule-017, req-rule-018 | ac-17, ac-18 | — | `src/game/rules.ts` | test-unit-016 | pass (CI) |
| req-rule-017, req-rule-018 | ac-17, ac-18 | — | `src/game/rules.ts` | test-unit-017 | pass (CI) |
| req-rule-007, req-rule-020 | ac-30 | — | `src/game/rules.ts` | test-unit-019 | pass (CI) |
| req-dice-006, req-dice-008 | ac-20 | — | `src/game/rules.ts` | test-unit-020 | pass (CI) |
| req-dice-010 | ac-21 | — | `src/game/rules.ts` | test-unit-021 | pass (CI) |
| req-rule-019 | ac-29 | — | `src/game/rules.ts` | test-unit-022 | pass (CI) |
| req-dice-011 | — | r-adr-0040 | `src/game/rules.ts` | test-unit-024 | pass (CI) |
| req-dice-004, req-dice-011 | — | — | `src/game/rules.ts` | test-unit-025 | pass (CI) |
| req-dice-005 | — | — | `src/game/rules.ts` | test-unit-026 | pass (CI) |
| req-dice-004, req-dice-011 | — | r-adr-0014, r-adr-0040 | `src/game/rules.ts` | test-unit-029 | pass (CI) |
| req-eng-001 | — | r-adr-0002 | `src/game/rules.ts` | test-unit-030 | pass (CI) |
| req-eng-002 | — | r-adr-0002 | `src/game/rules.ts` | test-unit-031 | pass (CI) |
| req-eng-007 | — | — | `src/game/rules.ts` | test-unit-033 | pass (CI) |
| req-dice-008, req-eng-008 | — | — | `src/game/rules.ts` | test-unit-034 | pass (CI) |
| req-eng-009 | — | — | `tests/bot.test.mjs` | test-unit-035 | pass (CI) |
| req-eng-010, req-rule-018 | — | — | `src/game/rules.ts` | test-unit-036 | pass (CI) |
| req-be-011 | — | — | `workers/room/auth.ts` | test-unit-046 | pass (CI) |
| req-be-012 | — | — | `workers/room/auth.ts` | test-unit-047 | pass (CI) |
| req-seat-008, req-seat-007 | ac-24 | — | `src/game/rules.ts` | test-unit-048 | pass (CI) |
| req-seat-003 | — | — | `src/game/rules.ts` | test-unit-054 | pass (CI) |
| req-sec-008 | — | — | `workers/room/auth.ts` | test-unit-062 | pass (CI) |
| req-cli-013 | — | — | `src/hooks/useGameSession.ts` | test-unit-063 | pass (CI) |
| req-be-004, req-sec-008 | — | r-adr-0042 | `src/components/GameModals.tsx, workers/room/auth.ts` | test-unit-064 | pass (CI) |
| req-prod-004, req-prod-009 | — | — | `src/components/GameModals.tsx` | test-unit-065 | pass (CI) |
| req-prod-008 | — | — | `src/game/playerProfile.ts` | test-unit-066 | pass (CI) |
| req-prod-004 | ac-04 | — | `src/game/playerProfile.ts` | test-unit-067 | pass (CI) |
| req-prod-004 | — | r-adr-0032 | `src/game/playerProfile.ts, src/game/rules.ts` | test-unit-068 | pass (CI) |
| req-prod-004 | — | — | `src/game/playerProfile.ts` | test-unit-069 | pass (CI) |
| req-eng-006 | — | — | `src/game/playerProfile.ts` | test-unit-070 | pass (CI) |
| req-prod-005, req-cli-012 | — | — | `src/game/playerProfile.ts` | test-unit-071 | pass (CI) |
| req-proto-016 | ac-31 | — | `src/game/playerProfile.ts` | test-unit-072 | pass (CI) |
| req-proto-013 | — | — | `src/game/playerProfile.ts` | test-unit-073 | pass (CI) |
| req-prod-004 | — | — | `src/game/playerProfile.ts` | test-unit-074 | pass (CI) |
| req-prod-004 | — | — | `src/game/playerProfile.ts` | test-unit-075 | pass (CI) |
| req-cli-002 | — | — | `src/game/playerProfile.ts` | test-unit-076 | pass (CI) |
| req-cli-004 | — | — | `src/game/playerProfile.ts` | test-unit-077 | pass (CI) |
| req-cli-006 | — | — | `src/game/playerProfile.ts` | test-unit-078 | pass (CI) |
| req-eng-006 | — | — | `src/game/playerProfile.ts` | test-unit-079 | pass (CI) |
| req-eng-006, req-proto-016 | — | — | `src/game/playerProfile.ts` | test-unit-080 | pass (CI) |
| req-proto-013, req-sec-011 | — | — | `src/game/playerProfile.ts` | test-unit-081 | pass (CI) |
| req-eng-005, req-eng-007, req-eng-008, req-rule-003, req-rule-017, req-rule-018, req-rule-022 | — | — | `src/game/rules.ts` | test-unit-082 | pass (CI) |
| req-dice-011, req-rule-017 | — | — | `src/game/rules.ts` | test-unit-083 | pass (CI) |
| req-eng-005 | — | — | `src/game/rules.ts` | test-unit-084 | pass (CI) |
| req-dice-006, req-dice-008 | ac-20 | — | `src/game/rules.ts` | test-unit-085 | pass (CI) |
| req-eng-008 | — | — | `src/game/rules.ts` | test-unit-086 | pass (CI) |
| req-rule-017, req-rule-018 | ac-17, ac-18 | — | `src/game/rules.ts` | test-unit-087 | pass (CI) |
| req-eng-006 | — | — | `src/game/rules.ts` | test-unit-088 | pass (CI) |
| req-cli-001 | — | — | `src/game/playerProfile.ts` | test-unit-090 | pass (CI) |
| req-cli-015 | — | — | `src/game/roomEntryRetry.ts` | test-unit-091 | pass (CI) |
| req-proto-007 | — | — | `src/game/netClient.ts` | test-unit-092 | pass (CI) |
| req-cli-015 | — | — | `src/App.tsx` | test-unit-093 | pass (CI) |
| req-proto-015 | — | — | `src/App.tsx` | test-unit-094 | pass (CI) |
<!-- TRACE:END -->

script đọc tag trong test để sinh bảng này (`npm run gen:trace`); không sửa tay. Quy ước cột `kết quả` (DIA-178/179/180): chỉ dòng có id `test-<tầng>-NNN` mới ghi `pass (CI)`; dòng chỉ có tag trong mã nguồn ghi `tag trong mã nguồn (chưa có test)`; mã `req-*` trong danh mục chưa có test được liệt kê riêng với `chưa có test`. Các dòng trùng id test được gộp thành một dòng (hợp nhất req/ac/luật/module) để mỗi id chỉ xuất hiện một lần. `npm run check:trace` chặn CI nếu bảng lỗi thời, có id trùng, thiếu `test-prop-004`/`test-sim-001`/`test-sim-002`, hoặc dòng không có test mà ghi `pass (CI)`; test không có tag `req`/`ac`/`r` chỉ được cảnh báo.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | đổi mẫu id test sang test-<tầng>-NNN theo bản đặc tả 01, thêm tầng prop, sec, i18n, a11y | openhands |
| 2026-12-20 | điền định dạng fixture, 12 fixture then chốt và ngưỡng simulation từ 11 | openhands |
| 2026-12-20 | thêm sáu lớp kiểm thử client và ma trận khung hình, ngôn ngữ | openhands |
| 2026-12-20 | điền cổng chất lượng, danh mục test theo tầng, kịch bản giao thức, luồng e2e, release gate | openhands |
| 2026-12-20 | cấp test id cho 11 yêu cầu còn `(chưa cấp)`; mọi yêu cầu giờ có dòng trong danh mục | openhands |
| 2026-12-20 | điền ma trận thiết bị và dòng ví dụ của ma trận truy vết | openhands |
| 2026-12-20 | thêm test-unit-055 và test-unit-056 cho hình học và bộ nạp linh vật | openhands |
| 2026-12-20 | thêm test-unit-057..060 cho bộ nạp GLB, nhuộm theo ghế và chuỗi dự phòng | openhands |
| 2026-12-20 | test-sim-002 có ngưỡng theo adr-0038; thêm test-unit-061 và test-proto-015 cho con giáp duy nhất | openhands |
| 2026-12-20 | ma trận thiết bị nêu tên máy: iphone 17 pro max giữ cổng 60 fps, android tầm trung giữ sàn 30 fps | openhands |
| 2026-12-21 | test-unit-024 theo adr-0040: một xúc xắc ra 6 được thêm một lần tung | diaryofagianna |
| 2026-12-21 | hạ trạng thái tài liệu xuống "target state" và ghi rõ phạm vi repo hiện tại là local-only (43 test Node + 3 test SSR; chưa có công cụ CI/fixture/sim 1000 ván/chi-square 10⁶) | diaryofagianna |
| 2026-12-21 | triển khai các cổng cục bộ & CI (`ci.yml`, 12 fixture JSON, `test-prop-004` 10⁶ lần tung, `test-sim-001/002`, `test:standings` với `tsx` pin trong `devDependencies`, `check:bundles`); áp dụng adr-0041 (`TURN_CAP = 2000`, `turnCapWinner`) và enforce ngưỡng 35–55% của adr-0038 trong `test:sim` | diaryofagianna |
| 2026-12-21 | thêm browser gates (22 test), `check:trace`, proxy TTI/tương phản, miễn trừ có ghi ở 61; ghi diễn tập rollback frontend local và công cụ đo `?perf=1` cho pc-002 | diaryofagianna |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-21 | gắn tag `req-ops-005` cho `test-sec-012` (kill switch `online`), cập nhật ma trận lên 27 dòng; ghi kết quả diễn tập rollback worker/d1/cờ trên prod | diaryofagianna |
| 2026-12-22 | sửa ánh xạ AC→test: gắn `test-unit-020/021` vào hai test luật xúc xắc có thật, tách `test-proto-006` (reconnect snapshot) thành check riêng, chuyển create/join E2E sang `test-e2e-016/017` và thêm `test-e2e-008/009` trong `tests/roomTimers.test.mjs` với đồng hồ giả; ma trận 34 dòng. `test-e2e-013` dời v1.2 theo adr-0042 | diaryofagianna |
| 2026-12-22 | thêm `test-e2e-021` (lượt bot native-bot trọn vẹn qua Worker thật) và `test-e2e-022` (do wake sau hibernation giữ kết nối); sửa số test `test:e2e:online` 3→4, `test:proto` 10→15 | diaryofagianna |
| 2026-12-22 | adr-0044: thêm `test-proto-016` (server đẩy snapshot cuối mỗi batch event trận, gồm cả batch timer ở `test-e2e-018`) và `test-proto-017` (client áp snapshot, bỏ snapshot cũ, giữ retry); `test:proto` 15→17, ma trận 43 dòng | diaryofagianna |
| 2026-12-22 | sau review: thêm `test-proto-018` (snapshot batch lobby: ready/settings/join/leave), `test-proto-019` (ghế 1 đi quân bằng `pieceId`), mở rộng `test-proto-014` (ack theo ghế + `leave` khớp `seatstatechanged`), `test-sec-015` (prune 24h), `test-e2e-020` (xoay guestId cùng IP vẫn bị chặn); `test:proto` 17→19, ma trận 45 dòng | diaryofagianna |
| 2026-12-22 | thêm `test-sec-016` (replay fail-closed + participant auth qua `Authorization`/`participant_token_hash`, kể cả khi bật cờ) và `test-sec-017` (leaderboard `LIMIT 100`); `test:sec` 12→14, ma trận 47 dòng | diaryofagianna |
| 2026-12-22 | v1.2: thêm `tests/v12.test.mjs` (8 test: `test-unit-002`, `test-sec-008/018/019/020`, `test-unit-046/047`, `test-e2e-013`) và `tests/e2e/onlinev12.spec.ts` (`test-e2e-023`); nối `test:v12` vào `test:all`, ma trận 56 dòng | diaryofagianna |
| 2026-12-22 | adr-0045: thêm `test-unit-063` (chạm quân một đích đi ngay, nhiều đích chọn bằng vòng sáng ô đích); `gen-traceability` đọc module từ tiêu đề test khi có nhắc `src/…`/`workers/…` nên dòng `test-unit-063` trỏ `src/hooks/useGameSession.ts` thay vì module đoán theo file; ma trận 129 dòng | diaryofagianna |
| 2026-12-22 | đồng bộ trạng thái v1.2.0: `test:v12` nạp migration `0001`–`0004`; `test:e2e:online` có 8 test (4 v1.1 + 4 v1.2 `test-e2e-023..026`); checklist release gate cập nhật replay đã bật participant-gated | diaryofagianna |
| 2026-12-22 | cập nhật số test thực tế của v1.2.0: `test:v12` 14 test, `test:sec` 15 test, tổng 127 node checks (README thống nhất) | diaryofagianna |
| 2026-12-22 | adr-0046: thêm `test-e2e-027` (phòng online, chủ phòng tung → xúc xắc 3d lăn rồi dừng, quan sát `data-dice-rolling`); `test:e2e:online` 8→9, ma trận 129→131 dòng | diaryofagianna |
| 2026-12-22 | `test-e2e-027` chống flaky: ghi lịch sử `data-dice-rolling` bằng MutationObserver (không lọt animation 0,34 s), chờ về `null` tối đa 20 s vì ghế bot kế tiếp có thể tung tiếp — CI `main` từng fail ở `toBeNull()` sau 5 s | diaryofagianna |
| 2026-12-22 | `test-e2e-027` thêm kiểm tiếng lắc online: đếm oscillator Web Audio sau khi bấm tung (tiếng `diceRoll` phát ở `onEvent('rolled')`, adr-0046) | diaryofagianna |
| 2026-12-23 | đợt bảo mật 1/3: `test-sec-002` đổi thành mặc định từ chối origin vòng lặp, thêm `test-sec-026/027/028` (auth không vọng lại origin loopback, Room DO kiểm origin trước khi đọc trạng thái, tra phòng 60 lần/phút theo ip băm và không đánh thức DO) và `test-e2e-028` (ping không đổi trạng thái vẫn re-arm ô alarm duy nhất của DO); `test:sec` 15→18, `test:proto` 19→20, ma trận 131→142 dòng | diaryofagianna |
| 2026-12-23 | `enterHome` chờ boot lâu hơn và tải lại một lần nếu [data-start] chưa hiện, để online e2e không đỏ vì race màn hình boot dưới tải CI | diaryofagianna |
| 2026-12-23 | sửa bảng công cụ test theo thực tế (node check tự viết, không vitest/fast-check/lighthouse) và ghi rõ danh mục id là kế hoạch: 65/114 id chưa có trong `tests/`, ma trận sinh tự động mới là nguồn sự thật | diaryofagianna |
| 2026-12-24 | browser gate chạy trên artifact production (`npm run build` + `vite preview --port 3000 --strictPort`) thay cho `npm run dev`; `retries` 1 ở CI, 0 khi chạy tay; local 22/22 pass (smoke 3, a11y 3, i18n 16) | diaryofagianna |
| 2026-12-24 | chốt Samsung Galaxy S10+ là điện thoại tầm thấp tham chiếu (Android 12, Chrome); đo pc-002 đạt 109 draw call, 59,88 fps ≥ 30 ở mức `cao`, đóng risk-002 và xác nhận a-002 | diaryofagianna |
| 2026-12-24 | đồng bộ câu chữ ngân sách với gate: bundle 300/400 kb là JS gzip (01, 21, 22, 41, 50); `test-perf-002` và ngưỡng draw call trong 22 ghi ≤ 160 đang áp dụng thay cho ≤ 80 cũ | diaryofagianna |
| 2026-12-24 | đợt 2: thêm `test-e2e-031` (kết quả online theo `matchended`, không chơi lại) và `test-e2e-032` (bàn 2d khi mất WebGL context), `test:standings` 4→7, `test:browser` 22→23, `test:e2e:online` 9→10, ma trận 146→152 dòng | diaryofagianna |
| 2026-12-24 | đợt 3: xoá `VictoryOverlay.tsx` (192 dòng chết) + nhánh `onBackToLobby`/`isHost` ngủ đông + 6 khoá i18n chỉ màn đó dùng; 4 test SSR chuyển sang `VictoryModal` nên `ac-16/17/18` vẫn được gate; `isWorkerOriginGatedRoute` đưa cửa origin vào router Worker (DO không còn bị đánh thức, D1 không bị chạm), thêm `test-sec-030`, `test:sec` 19→20, ma trận 152→153 dòng | diaryofagianna |
| 2026-12-24 | đợt 4 (nhóm đóng sớm): `fetchOnlineReplay` phân biệt 403/404/dữ liệu kém, kết quả online hiện `replayOnlineUnavailable` và dùng `replayOnlineTitle`, thêm `test-unit-064`, mở rộng `test-e2e-031` để kiểm nút replay online (và SSR kiểm thông báo 403); xoá `GameHud.tsx` và 36 khoá i18n chết (còn 303/key ngôn ngữ); generator ma trận gộp id trùng, đưa `test-prop-004`/`test-sim-001/002` vào ma trận, chỉ ghi `pass (CI)` cho dòng có `test-*` và liệt kê mã `req-*` danh mục chưa có test (`chưa có test`) — ma trận 153→200 dòng, 87 id duy nhất | diaryofagianna |
| 2026-12-24 | đợt 5 (P1 bảo mật): `GET /api/auth/start` qua shard `auth_start` (10/10 phút + 30/ngày) trước khi ghi `auth_pending`, POST `/api/auth/*` đổi phiên bắt buộc `application/json`, bot lỗi lùi alarm 250 ms→30 s và dừng sau 6 lần; thêm `test-sec-031/032`, `test-e2e-033` (v12 14→16, proto 9→10, sec 20 giữ nguyên), ma trận 200→201 dòng | diaryofagianna |
| 2026-12-24 | đợt 6 (CI/Pages): dời `test:sec` xuống sau build, `test-sec-001` fail nếu thiếu `dist/` + `scripts/scan-secrets.mjs` + `gitleaks` 8.24.2; thêm `public/404.html` & `spa-fallback.js` (`test-sec-033`, `test-e2e-034`, đóng risk-004/010); bật video/trace + upload artifact khi browser E2E fail; đối chiếu release gate với `ci.yml` | diaryofagianna |
| 2026-12-24 | đợt 7 (backend tải): replay `match_events` có `LIMIT 5001` + cờ `truncated`, leaderboard cache Cache API 30/60 giây, chat ghi delta `room_chat_v1` thay vì toàn state; thêm `test-sec-034/035`, `test-e2e-035`, ma trận 202→204 dòng | diaryofagianna |
| 2026-12-24 | đợt 8 (sửa CI #150/#151 + DIA-151): dời `REPLAY_EVENT_LIMIT`/`LEADERBOARD_CACHE_*` sang `workers/room/limits.ts` vì workerd từ chối export giá trị thường ở module entry ("Incorrect type for map entry"), thêm `test-sec-036` chặn tái diễn; tab xếp hạng phân biệt lỗi/tắt/rỗng/thành công với nút thử lại (`fetchLeaderboard` trả `LeaderboardFetch`), sửa ghi chú lịch sử guest 20→30 ván, thêm `test-unit-065`, `test-e2e-036` | diaryofagianna |
| 2026-12-24 | đợt 9 (DIA-181): thêm cờ dev-only `E2E_RATE_LIMIT_RELAXED` (nhân trần shard ×10, chỉ hiệu lực khi `ALLOW_LOCALHOST_ORIGINS` bật) để bộ online E2E không cạn ngân sách `create_10m` khi `test-e2e-021` retry; `RateLimiter.check` nhận `limitOverride` tuỳ chọn, `checkGlobalRateLimit` chuyển cờ `relaxed` cho shard; CI + config online bật cờ này; thêm `test-sec-037` (truth table + trần production giữ nguyên), cập nhật docs/40 + ADR-0043 | diaryofagianna |
| 2026-12-24 | đợt 10 (DIA-164/165): `lint` tách khỏi typecheck thành oxlint độc lập (`.oxlintrc.json`, `--deny-warnings`, 0 lỗi/0 cảnh báo sau khi dọn 92 finding: 88 import thừa, 2 callback chết ở App.tsx, spread/length-check thừa, regex ký tự điều khiển có chủ đích kèm disable); `test:coverage` = `scripts/check-coverage.mjs` đo LCOV toàn phạm vi 26 file logic UI (file không được nạp tính 0%), ngưỡng toàn phạm vi 80/80 đạt ~94.4/86.9, engine 95/90 giữ nguyên; thêm `tests/clientLogic.test.mjs` (16 test `test-unit-066…081`), `onlineConfig` dùng `import.meta.env?.` an toàn trong Node; CI tách bước typecheck/lint và đổi tên cổng coverage | diaryofagianna |
| 2026-12-25 | thêm chế độ `--audit` (`npm run check:trace:audit`, nối vào `verify` ngay sau `check:trace` và vào `test:all`): mọi id `test-<tầng>-NNN` nêu ở ô id của bảng kế hoạch `docs/50` + `docs/11` phải có trong `tests/`, nhận dạng cả dạng rút gọn `test-proto-002 / 003 / 004`, chỉ đọc ô đầu/cuối nên dòng lịch sử thay đổi không bị tính là claim. Dọn bảng theo chiều ngược với `check:trace`: ở nền `a7d6fd9` có 62 ô id trong tài liệu này và 9 ô ở `docs/11` chưa có test thật nên chuyển thành `dự kiến: <tầng>-NNN`. Sau khi hợp nhất main, `de62ad1` thêm `tests/bot.test.mjs` cho DIA-70 nên `test-unit-035` quay lại dạng claim, còn `b49d0e6` đưa `test-prop-004`/`test-sim-001/002` vào tên test nên số cảnh báo giảm 5→2. Hiện trạng cổng: 75 ô claim + 61 ô `dự kiến` ở tài liệu này, 8 ô `dự kiến` ở `docs/11`, audit thời điểm đó 0 id thiếu, ma trận tái sinh 222 dòng / 114 id duy nhất | diaryofagianna |
| 2026-12-25 | gắn hai id còn lơ lửng trong comment vào tên test thật: `test-proto-011` (token mới đóng kết nối cũ, `req-proto-012`) nhập vào danh sách rút gọn của check `test-proto-005 / …` vì kịch bản reconnect đã được assert sẵn ở đó; `test-proto-015` (`req-seat-010`) thành check riêng `test-proto-015` vì vế "ready lại sau khi rời ghế thì nhận" chưa có ai kiểm — check mới dựng phòng lobby hai ghế, chặn con giáp trùng bằng `character_taken`, cho `classic` không bị khoá, rồi `leave` và chứng minh con giáp được giải phóng. Audit hết cảnh báo (2→0), ma trận 222 dòng / 115 id, `req-seat-010` rời danh sách "chưa có test" (55→54) | diaryofagianna |
| 2026-12-25 | mở cổng `check:trace:audit` sang `docs/31` (thêm vào `planDocs` trong `scripts/gen-traceability.mjs`) và xoá hai id ma tài liệu đó nêu: `test-unit-061` của `req-seat-010` đổi sang `test-proto-015`, `test-e2e-010` của `req-seat-006` hạ về `(chưa cấp)` vì danh mục trên vẫn ghi `dự kiến: e2e-010`; `docs/adr/ADR-0039` cũng đổi ô `liên kết` sang `test-proto-015`. Đã dò cổng bằng cách tạm chèn `test-ghost-999` vào bảng `docs/31`: audit in `FAIL … docs/31-room-session-lifecycle.md:146` và exit 1, then khôi phục. Audit tại thời điểm đó: 75 id claim / 0 thiếu / 0 cảnh báo trên cả ba tài liệu | diaryofagianna |
| 2026-12-25 | cấp id cho `tests/engine.test.mjs` (32 test chỉ mang tag `req-*`/`ac-*` nên bị ma trận xếp là "tag trong mã nguồn (chưa có test)"): 14 test khớp kịch bản đã dự kiến trong danh mục nên thăng `test-unit-011`/`012`/`013`/`014`/`016`/`017`/`024`/`025`/`026`/`029`/`030`/`031`/`034`/`036` từ `dự kiến:` sang claim (test vượt cửa + vào đường đích ghi dạng rút gọn `test-unit-013 / 014`), một test `recordMatch` trùng kịch bản ô có sẵn nên repoint sang `test-unit-068` kèm `[req-prod-004]`, bảy id mới `test-unit-082`–`088` cấp cho playout bất biến, trần lượt gốc không phát lượt thưởng, `assertInvariants` inv-10/11/12 + stale fields, `legalChains` giữ đuôi trùng nước đầu, `computeCaptureProbability`, `getStandings`, replay command-log. Ma trận tái sinh 222→200 dòng (các test chung id gộp một dòng theo DIA-179) nhưng số id duy nhất tăng 115→136 và req danh mục chưa có test giảm 54→36; audit 96 id claim / 0 thiếu / 0 cảnh báo, `node tests/engine.test.mjs` 35/35 | diaryofagianna |
| 2026-12-25 | sửa cổng `test:coverage` trên Windows: Node xuất `SF:` trong LCOV theo dấu tách của hệ điều hành còn danh sách scope dựng bằng `/`, nên cả 26 file đều tra không ra và bị kết luận "chưa được test nạp (0%)"; chuẩn hoá dấu tách (và đọc dòng theo `\r?\n`) thì cổng đo thật tại chỗ: `rules.ts` 98,31/92,89, `guestId.ts` 91,78/90,91, toàn phạm vi 94,38/87,03 — PASS. Trước đó cổng chỉ xanh trên CI Linux, lỗi không lộ ở máy Windows | diaryofagianna |
| 2026-12-25 | `enterHome` kích hoạt nút ngôn ngữ bằng `press('Enter')` thay vì `.click()`: dialog boot bật `pointer-events:none` ngay khi bắt đầu rời nên click thua race retry đến hết 90s và vòng retry reload không bao giờ chạy; kèm bước kiểm `<html lang>` để tải lại nếu ngôn ngữ không dính. Hai case `360x640` (vn, en) hết đỏ, cả ba bảng `360x640` xanh | diaryofagianna |
| 2026-12-25 | hoàn tất đợt rà id ma ngoài ba tài liệu đã phủ: 55 ô và câu ở 13 file markdown sửa theo hai chiều — 39 chỗ hạ xuống `dự kiến: <tầng>-NNN` (giữ đúng số id danh mục đã cấp chỗ), 12 chỗ repoint sang test thật đang claim cùng `req`/`ac` trong đó 9 chỗ giữ thêm ô `dự kiến` cho phần chưa phủ, còn lại là ví dụ định dạng và một câu phân bổ id. `planDocs` trong `scripts/gen-traceability.mjs` thôi là danh sách tay giữ: cổng liệt kê toàn bộ `README.md` + `docs/**/*.md` (70 file). Đã dò bằng cách tạm chèn `test-ghost-999` vào bảng `docs/30`: audit in `FAIL … docs/30-multiplayer-protocol.md:340` và exit 1, sau đó khôi phục. Audit hiện tại: 110 id claim / 0 thiếu / 0 cảnh báo; ma trận vẫn 200 dòng / 136 id | diaryofagianna |
| 2026-12-25 | mở cổng `check:trace:audit` sang văn xuôi: `plannedIdClaims` đọc thêm mọi dòng ngoài bảng và blockquote, nên 18 chỗ nêu `test-…` trong `liên kết:` của `docs/adr` (và một câu ở ADR-0045) lộ ra là id chưa từng có test. Hạ 15 chỗ xuống `dự kiến: <tầng>-NNN` theo đúng ô danh mục (unit-010/019/022/023/040/041/042/044/057/058/060, prop-002/003, e2e-003/005), thay `test-unit-049` ma ở ADR-0033 bằng `dự kiến: e2e-010, unit-032`, và sửa câu ADR-0045 nêu `test-e2e-012` thành `dự kiến: e2e-012`. Sửa danh mục `test-unit-012` cho khớp tag thật `[req-rule-008][req-rule-012]` (bỏ `req-rule-009`/`010` và mô tả sai), `test-unit-011` nhận thêm `req-rule-010`; `docs/10` đổi `req-rule-009` sang `dự kiến: unit-089` (cấp id giữ chỗ, danh mục `docs/50` thêm dòng `dự kiến: unit-089`), `req-rule-010` sang `test-unit-011`. Ma trận vẫn 200 dòng / 136 id, 36 req danh mục chưa có test. Audit sau sửa: 121 id claim / 0 thiếu / 0 cảnh báo | diaryofagianna |
| 2026-12-25 | DIA-177: chốt ngân sách draw call ≤ 160 bằng [adr-0048](adr/ADR-0048-draw-call-budget-160.md) (thay ≤ 80 cũ); `test-perf-002`, `pc-002` và `req-cli-006` giữ nguyên ngưỡng 160 / tam giác ≤ 150k; `check:perf-snapshots` trên snapshot run4 vẫn fail tam giác 294.608 > 150.000 chờ đo lại DIA-168 | diaryofagianna |
| 2026-12-25 | DIA-168: dựng lại bản build production tại chỗ và đo bằng Chromium headless (SwiftShader, giả lập chuỗi GPU để cảnh bật bóng đổ + pixelRatio 1,5 như máy thật) cho ván 4 ghế / 16 quân GLB: bản trước `847ded4` ra 294.464 tam giác, khớp số pc-002 run4 294.608 nên probe đếm đúng; bản `847ded4` vẫn 159.936 > 150.000 nên chưa đạt. Giảm tam giác GLB thêm một lượt (weld + simplify ratio 0,6 error 0,05; 47.061 → 28.721) đưa về 112.632 (4 con giáp mặc định) / 137.896 (4 con giáp nặng nhất), draw call 105 ≤ 160. Đây là proxy hình học, không thay thế pc-002; DIA-168 vẫn chờ đo lại trên hai máy thật | diaryofagianna |
| 2026-12-25 | DIA-168 (tiếp): đo thật build `0d4ff2bd20fe`: Android Galaxy S10+ đạt — 107 draw call, 112.776 tam giác ≤ 150.000, 59,88 fps ≥ 30 (`reports/pc-002-mid-range-android-2026-12-25.json`, thay snapshot run4 Android cũ làm lịch sử). iPhone 17 Pro Max ra 275.744 tam giác = 37.616 + 2×118.992 + 144, tức vẫn vẽ GLB gốc trước `847ded4` do PWA `CacheFirst` (`zodiac-glb-cache`, 30 ngày, khoá theo URL) trả cache cũ — không dùng làm kết quả. Sửa: `zodiacGlbUrl` gắn `?v=<buildId>` (test mới trong `tests/assets.test.mjs`), `check:perf-snapshots` chỉ chấm snapshot mới nhất theo thiết bị, giữ file cũ làm lịch sử (`--all` để chấm tất cả; test mới trong `tests/perf.test.mjs`). Ma trận 200 dòng / 136 id; audit 121 id / 0 thiếu | diaryofagianna |
| 2026-12-25 | DIA-168 (đóng): iPhone 17 Pro Max đo lại build `73d169c59696` (URL GLB kèm `?v=<buildId>`) ra 107 draw call, 112.776 tam giác ≤ 150.000, 59,99 fps ≥ 60 — đạt cả ba ngưỡng, khớp Android 112.776 và proxy 112.632 + 144. Cả hai thiết bị tham chiếu đạt pc-002 với ngân sách tam giác; `reports/pc-002-iphone-17-pro-max-2026-12-25.json` + `reports/pc-002-mid-range-android-2026-12-25.json`, `check:perf-snapshots` xanh 2/2, snapshot run4 giữ làm lịch sử | diaryofagianna |
| 2026-12-25 | DIA-85: nối `npm run check:perf-snapshots` vào job `verify` của `.github/workflows/ci.yml` (sau `check:bundles`) và `test:all`, để CI tự gate draw call ≤ 160, tam giác ≤ 150 k và sàn fps trên snapshot thiết bị thật mới nhất mỗi máy (`reports/pc-002-*.json`); cập nhật bảng release gate (`check:perf-snapshots` là mục tự động, đo tay `?perf=1` trước release vẫn giữ) | diaryofagianna |
| 2026-12-25 | DIA-85: `test-perf-002` phủ thêm chính sách suy giảm chất lượng `src/perf/qualityGovernor.ts` (6 test mới: lưu mức theo thiết bị, ngưỡng 45/30 fps cho 10 giây đầu, hiệu ứng từng mức, cửa sổ 3 giây dưới 30 fps hạ mức thấp, người chơi tự chọn) — coverage `qualityGovernor.ts` 100% line/branch; ma trận 200 dòng / 136 id, audit 121 id / 0 thiếu | diaryofagianna |
| 2026-12-25 | DIA-129: thêm `test-perf-003` (`tests/slo.test.mjs`, chạy trong `npm test`/CI) kiểm `config/slo-alerts.json` khớp bảng SLO, bảng cảnh báo, mỏ neo runbook và chính sách sự cố ở `docs/41`; `req-ops-004` có test thay vì `dự kiến: perf-003` (100 phòng đồng thời vẫn dự kiến) | diaryofagianna |
| 2026-12-25 | DIA-129 (kích hoạt): `test-perf-003` phủ thêm `scripts/monitor-slo.mjs` (đánh giá ngưỡng, tỷ lệ probe, nội dung issue kèm owner/runbook/thời gian phản hồi, truy vấn D1) và `.github/workflows/slo-monitor.yml` (cron 5 phút khớp cửa sổ `p1-availability`, job `health` + `d1`); bổ sung ghi chú lịch định kỳ ngoài bảng release gate | diaryofagianna |
| 2026-12-25 | DIA-129 (SLI thật): `test-perf-003` lên 11 check, phủ `workers/room/sloMetrics.ts` (bucket 5 phút, histogram, merge khi flush), `coreRoom.ts` (`reconnectAttempt` trên resume thành công/thất bại), `migration 0005` và `aggregateSliMetrics` (đủ 6/6 rule); ma trận 200 dòng / 137 id, audit 122/122 | diaryofagianna |
| 2026-12-25 | DIA-17: bổ sung hướng dẫn nhập môn lần đầu `src/components/OnboardingModal.tsx` + `src/onboarding/onboarding.ts` (3 bước theo `req-prod-001`, bước 3 ghi chú mất dữ liệu khách và nút liên kết khi bật online theo `req-prod-009`, mở luật trong game, i18n vn/en/ru, lưu `localStorage` `zodiacludo.onboarding.v1`, mở lại từ menu Cài đặt; Escape trên boot không tắt nhầm onboarding và Escape khi đang xem Luật đóng Luật trước). Danh mục `dự kiến: e2e-003` thăng thành `test-e2e-003` (`smoke.spec.ts`), ADR-0032 cập nhật liên kết, `enterHome`/`onlinev12` bỏ qua onboarding; ma trận `req-prod-007` chuyển từ `chưa có test` sang `test-e2e-003` (`pass (CI)`) | diaryofagianna |
| 2026-12-25 | DIA-72: `test-sim-002` bổ sung đo p95 chọn nước `chooseBotChain`, `blockedTurns`/`blockedRolls`, histogram độ dài ván, tỷ lệ thắng theo ghế, tách `finished`/`turnCap` và ghi JSON (`--out`, mặc định `reports/sim-latest.json` mang `commitSha`); thêm `test-sim-003` chặn p95 > 5 ms. `ci.yml` thêm `schedule` cron `17 3 * * *` cho job `simulation` (kèm artifact upload), chỉ rõ `verify`/`deploy` không chạy nightly; thay lệnh pnpm giả bằng `npm run test:sim` thật; cập nhật lại số đo sim mới nhất. DIA-82: thêm `test-unit-090` (`req-cli-001`), gắn thêm `req-cli-001` vào `test-e2e-001`, chuyển `test-unit-076` sang `req-cli-002` cho đúng nội dung `onlineConfig`; sửa bảng công cụ mục client bỏ `vitest`/testing-library cũ; không tái sử dụng id dự kiến `unit-089` | diaryofagianna |
| 2026-12-26 | DIA-141: thêm `test-perf-004` (`tests/assumptions.test.mjs`, chạy trong `npm test`/CI) — đo 2 rows written/khung, ngân sách gói miễn phí (a-001 sai cho tải liên tục: hết hạn mức sau 12,5 phút ở 100 phòng), đối chiếu báo cáo `reports/room-cost-2026-12-26.json` và trạng thái a-001..a-005 ở `61`; `req-ops-006` có test thay vì `dự kiến: perf-003` | diaryofagianna |
| 2026-12-26 | DIA-186: `test-e2e-005` vào `tests/e2e/smoke.spec.ts` (offline ván bot sau lần tải đầu, `req-cli-017`); `check:bundles` chặn precache PWA ≤ 1,5 MB, cấm `.woff`/3 chunk 3D lazy và kiểm route runtime `zodiac-lazy-3d-js`/`zodiac-glb-cache` khớp GLB có `?v=`; cập nhật `test-perf-002` | diaryofagianna |
| 2026-12-26 | DIA-141: id dự kiến cho "100 phòng đồng thời" đổi từ `perf-003` sang `load-005` — `test-perf-003` đã thuộc bài kiểm tra cảnh báo SLO (DIA-129) nên hai ô cùng ghi một id là lỗi cấp id, không phải id trống; tầng cũng phải là `load` vì bảng tầng đầu tài liệu mapping "100 phòng đồng thời, rate limit" sang k6 chạy trước release. Dòng này chỉ còn `req-be-008` vì `req-ops-006` do `test-perf-004` claim | diaryofagianna |
| 2026-12-27 | DIA-129 (độ tươi bản sao): `f437b1b` đã thêm rule thứ bảy `p2-d1-backup-freshness` (`offsite_backup_age_hours > 30`, `∞` khi chưa từng có run `success`) và nâng `test-perf-003` lên 13 check (`backupFreshnessHours`, `collectBackupFreshness`, job `backup` với `actions: read`) mà bảng kế hoạch và lịch sử chưa ghi; bổ sung ô kế hoạch của `test-perf-003` và dòng này — ma trận 213 dòng / 154 id, audit 133/133 | diaryofagianna |
| 2026-12-27 | DIA-129 (dọn ba điểm lệch nhỏ trên `main`): đổi tựa check `slo_samples` từ "all six alert metrics" sang "the four streaming metrics behind three alerts" (bảy rule từ `f437b1b` nhưng `aggregateSliMetrics` chỉ dẫn 4 metric streaming, ba trong số đó cấp cho `p1-availability`/`p2-latency`/`p3-reconnect`); thêm `serializeMetrics` để `∞` của `offsite_backup_age_hours` in thành `no-success-run` thay vì `null` trong dòng `Metrics raw` của step summary; check docs/41 giờ buộc mỏ neo runbook duy nhất (mỏ neo `runbook-p2-bao-cao` từng trùng ở `41`) — vẫn 13 check, ma trận 213 dòng / 154 id, audit 133/133 | diaryofagianna |
| 2026-12-28 | DIA-191: `test-sim-002` ghi thêm `leaderAtTurn` — tỷ lệ ghế dẫn đầu ở lượt N = 800/1200/1600 thắng chung cuộc cho cả hai chế độ xúc xắc, tách `all`/`finished`/`turnCap`, kèm `ties`; thêm assertion báo cáo có đủ ba mốc; không đổi luật, fixture, `TURN_CAP` hay ngưỡng adr-0038; cập nhật bảng mục tiêu simulation, mô tả JSON, danh mục và adr-0050 | diaryofagianna |
| 2026-12-28 | DIA-190: thêm adr-0051 — `test-sim-002` chặn thêm `finished.smartWinPct` (hai xúc xắc 35–55%, một xúc xắc 30–55%); báo cáo ghi `finished.winBandPct`/`inBand`, `finishedWinBandPct`, `thresholds.finishedSmartWinPct`; cập nhật bảng mục tiêu simulation, mô tả JSON, danh mục, docs/12, adr-0038 và adr-0050 | diaryofagianna |
| 2026-12-28 | DIA-187: `check:trace:audit` bắt thêm placeholder `prop-`/`unit-`/`perf-`/`e2e-`/`a11y-`/`load-`/`sec-` — phải đăng ký ở danh mục (`dự kiến:` hoặc `không áp dụng:`) và không được trỏ tới test đã tồn tại; thăng 8 placeholder thành test thật (`test-prop-001/003/006/008`, `test-unit-010/015/019/022` trong `tests/engine.test.mjs`, engine 35→43 test), bỏ `prop-007` (đã có `test-unit-082`/`test-unit-084`), ghi `không áp dụng: perf-001` (đo k6 ngoài repo, `61` exempt-001); sửa các placeholder cũ ở `docs/11` và ADR-0027; ma trận 214 dòng / 163 id, 23 req danh mục chưa có test | diaryofagianna |
