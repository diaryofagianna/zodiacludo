# ADR-0049 · hoàn thiện hợp đồng stack client và bot chạy main thread

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-25 | diaryofagianna | — |

> 2026-12-25: quyết định này bổ sung adr-0001 và sửa một phần adr-0027 (chỉ cụm "trong web worker"). adr-0027 vẫn `approved` cho phần PWA precache và offline.

## bối cảnh

- bản đặc tả ban đầu ghi stack client gồm `@react-three/fiber`, `gsap`, `zustand`, `i18next`, và tài liệu kiến trúc `02` cùng adr-0027 mô tả một "bot worker" chạy web worker với package `@zodiac/rules`. adr-0001 đã chốt three.js trực tiếp, tailwind, không zustand/i18next và engine `src/game/rules.ts`, nhưng chưa chốt rõ gsap, test runner và nơi chạy bot.
- rà soát mã thật cho thấy repo đơn này không có thư mục `packages/`: room durable object (`workers/room/`) và client (`src/`) import trực tiếp cùng module `src/game/rules.ts`. không có zustand, i18next, gsap, `@react-three/fiber`/`drei` hay vitest trong `package.json`.
- bot local (`src/hooks/useGameSession.ts` → `src/game/bot.ts` `chooseBotChain`) đang chạy đồng bộ trên main thread với `setTimeout` tạo độ trễ 600–900 ms (`req-eng-009`), không phải trong web worker.
- cổng mô phỏng đo `chooseBotChain` bằng `performance.now()` trong `tests/sim.test.mjs` (`test-sim-003`) xác nhận thởi gian chọn nước p95 nằm sâu dưới ngưỡng ≤ 5 ms ở `12` §đo chất lượng (không tính `apply()` và không tính độ trễ UI 600–900 ms). Số đo thật ngày 2026-12-25 trên 2×1.000 ván `test-sim-002` (Node 22 trên Windows): p95 của `smart` đạt **0,0718 ms** ở chế độ một xúc xắc và **1,2927 ms** ở chế độ hai xúc xắc; p95 của mọi nước bot (`all`) là 0,0424 ms và 0,4795 ms.

## quyết định

hợp đồng stack client chính thức là: react 19 + typescript strict (`tsconfig.json` `strict: true`) + vite + three.js trực tiếp (không `@react-three/fiber`/`drei`, không gsap — nội suy camera và animation chạy trong vòng `requestAnimationFrame` của three.js bằng `lerp` và easing `1 - exp(-k*dt)`/`1 - (1-t)^3`) + tailwind css 4; state quản lý bằng react hooks (`App`, `useGameSession`, `useOnlineRoom`, không zustand); i18n bằng module nội bộ `src/i18n` (không i18next); engine là module typescript thuần tại `src/game/rules.ts` dùng chung cho client và room durable object (không package `@zodiac/rules` hay `packages/rules`); unit test chạy bằng script node esm (`node tests/*.test.mjs` với `node:assert/strict` và hàm `check()` tự viết, không vitest, không chạy bằng `node --test`) cộng `tsx --test` cho test ssr (`standings.test.tsx`) và `@playwright/test` + `@axe-core/playwright` cho browser, lint bằng `oxlint`. ván bot và ván tại chỗ chạy engine cùng lựa chọn nước bot (`chooseBotChain`) trên main thread của web app, điều phối bằng `setTimeout` 600–900 ms, không dùng web worker; ngân sách p95 ≤ 5 ms cho hàm chọn nước được kiểm soát bằng cổng mô phỏng.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| bot và engine local trên main thread (chọn) | một luồng state duy nhất, không serialize `GameState` qua message, code đơn giản và tái lập tất định; p95 chọn nước đo được ≪ 5 ms nên không chặn khung hình | mỗi lần bot tính nước là một đoạn chạy đồng bộ ngắn; phải giữ cổng p95 ≤ 5 ms để chặn hồi quy khi đổi trọng số |
| chuyển bot sang web worker riêng | tách công việc tính toán nặng khỏi luồng ui | thêm bundle worker và giao thức message hai chiều, serialize state mỗi lượt, phức tạp hoá `take_control`/offline; không có nhu cầu khi p95 chọn nước chỉ ~vài phần mưới ms |
| dùng r3f/drei + gsap + zustand + i18next theo đặc tả gốc | thêm sẵn abstraction ui/animation/state/i18n | tăng bundle và số lớp trừu tượng, lệch toàn bộ code cảnh, state và i18n đã kiểm chứng trên thiết bị thật; phải viết lại phần đang đạt `pc-002` |
| chuyển unit test sang vitest hoặc `node --test` | chuẩn runner phổ biến | bộ script `node` + `assert` + `check()` hiện tại đã chạy thẳng file `.ts` bằng type stripping của node 22, đo coverage LCOV trong `check-coverage.mjs` và xanh trong CI; đổi runner không mang lại hành vi mới |

## hệ quả

- `adr-0001` được bổ sung phần chưa nêu (không gsap, test runner là script node + `assert`/`check()` chứ không phải `node --test` hay vitest); `adr-0001` giữ trạng thái `approved`.
- `adr-0027` giữ trạng thái `approved`: chỉ cụm "trong web worker" ở câu quyết định được sửa thành chạy trên main thread của web app; phần pwa precache, offline cho bot/tại chỗ, online bắt buộc có mạng và không cache websocket/snapshot không đổi.
- `02`, `01` (`req-prod-005` dùng module `src/i18n`), `21`, `22` (nội suy camera bằng three.js thay gsap) và bảng công cụ test ở `50` cập nhật theo quyết định này; quyết định được ghi cùng pr sửa tài liệu và cổng kiểm chứng, không sửa tài liệu tùy tiện để giả vờ đạt stack cũ.
- cổng tự động: `test-unit-090` kiểm hợp đồng stack trong `package.json`/`tsconfig.json`/tài liệu active và `test-sim-003` chặn hồi quy p95 chọn nước > 5 ms; `test-e2e-001` tiếp tục kiểm ván bot khởi động không cần tài khoản.
- đánh đổi còn lại: cổng p95 ≤ 5 ms đo trong node trên runner CI/máy dev (CPU nhanh hơn điện thoại tầm trung vật lý); số lần gọi đơn lẻ có outlier GC/JIT (max đo được tới ~206 ms ở chế độ hai xúc xắc nhưng chỉ chiếm phần nhỏ hơn nhiều so với 5% số nước nên không ảnh hưởng p95). Khi đổi trọng số bot hoặc thuật toán `bot.ts` phải giữ `test-sim-003` xanh và xem lại `maxMs` cùng trải nghiệm khung hình thật (`pc-002`).

liên kết: 02, 12, 21, 22, 50; adr-0001, adr-0027, adr-0038; req-cli-001, req-prod-005, req-eng-009; test-unit-090, test-sim-003, test-e2e-001.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-82: chốt stack thực tế (three.js trực tiếp, không r3f/drei/gsap/zustand/i18next/vitest, engine `src/game/rules.ts`, script node test + oxlint) và bot/local chạy main thread; sửa một phần cụm "trong web worker" của adr-0027 | diaryofagianna |
