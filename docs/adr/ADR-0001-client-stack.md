# ADR-0001 · stack client

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

> 2026-12-25: [adr-0049](ADR-0049-client-stack-and-main-thread-bot.md) bổ sung phần chưa chốt trong adr-0001: không gsap (nội suy chạy trong vòng render three.js), test runner là script node với `node:assert/strict` và `check()` tự viết (không vitest, cũng không phải `node --test`), lint bằng `oxlint`, và chốt bot/local chạy main thread.

## bối cảnh

- frontend là file tĩnh trên github pages: không server node, không biến môi trường lúc chạy.
- cần cảnh 3d chạy được trên điện thoại tầm trung, tải nhanh trên mạng di động.
- cần ba ngôn ngữ vi/en/ru, có dấu tiếng việt và chữ cyrillic.
- cùng một bộ luật phải chạy ở client (bot, local) và ở server (phòng online, v1.1), nên engine phải tách khỏi ui.
- đội nhỏ, muốn một ngôn ngữ và một bộ công cụ cho cả client lẫn engine.

ràng buộc liên quan: 02 (ràng buộc nền tảng), 21 (cấu trúc client), 22 (ngân sách 3d), 41 (deploy tĩnh).

## quyết định

react + typescript + vite + three.js dùng trực tiếp (không `@react-three/fiber`/`drei`), tailwind css cho ui; engine là module typescript thuần tách khỏi ui (`src/game/rules.ts`), không import react. không dùng zustand/i18next — state cục bộ bằng hook react, i18n bằng module nội bộ (`src/i18n`). q-001 đã đóng theo hướng three.js trực tiếp.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| react + typescript + vite + three.js trực tiếp | kiểm soát vòng render, ít lớp trừu tượng, build tĩnh đơn giản | phải tự nối react với scene |
| react + typescript + vite + react-three-fiber | viết cảnh 3d theo component, dễ tái sử dụng | thêm lớp trừu tượng, khó chẩn đoán hiệu năng |
| svelte hoặc vue | bundle nhỏ hơn | lệch khỏi stack đã nêu ở 21 |
| babylon.js thay three.js | nhiều tính năng sẵn | nặng hơn, ít ví dụ cho nhu cầu này |

## hệ quả

- 21 ghi ranh giới ui/engine theo hướng engine là thư viện thuần.
- 22 tự quản vòng render và vòng đời scene.
- 41 chỉ cần build tĩnh và deploy github pages.
- xem lại quyết định nếu ngân sách hiệu năng ở 22 không đạt trên thiết bị mục tiêu.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-24 | đồng bộ phần quyết định với code và `21`: three.js trực tiếp, engine `src/game/rules.ts`, tailwind css, không zustand/i18next; bỏ câu "chưa chốt"; sửa câu trả lời q-001 ở `61` | diaryofagianna |
| 2026-12-25 | DIA-82: thêm blockquote dẫn adr-0049 cho các phần chưa nêu trong quyết định gốc (không gsap, test runner script node + `check()`, oxlint, bot main thread); adr-0001 giữ nguyên `approved` | diaryofagianna |
