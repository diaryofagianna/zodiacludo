# 21 · client architecture

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 02, 11 | adr-0001, adr-0045, adr-0046, adr-0049 | 2026-12-25 |

> mục đích: định nghĩa cấu trúc code client, ranh giới giữa ui, engine và 3d.
> ngoài phạm vi: giao diện người dùng (xem 20), asset 3d (xem 22), message mạng (xem 30).

yêu cầu miền `req-cli-*` chia ba nơi: bố cục, i18n và tiếp cận ở 20; kiến trúc, state, pwa, lưu cục bộ ở đây; camera và cảnh 3d ở 22.

## mục tiêu và ràng buộc

| mục tiêu | ngân sách |
| --- | --- |
| chơi mượt trên mobile tầm trung | ≥ 30 fps đầy đủ hiệu ứng; ≥ 60 fps khi khoá camera và tắt bóng đổ |
| vào chơi nhanh | tti ≤ 3 s trên 4g |
| bundle nhẹ | shell ≤ 300 kb JS gzip; phần 3d tải trễ ≤ 400 kb JS gzip |
| một tay | hành động chính trong vùng ngón cái |
| ngoại tuyến | ván bot và ván tại chỗ chạy hoàn toàn offline sau lần tải đầu |
| truy cập | wcag 2.1 aa: 44 px, 16 px, tương phản 4.5:1 và 3:1 |
| cài được | pwa cài trên ios và android, offline shell |

ràng buộc: chỉ web (không native); 3d cần webgl2; thiếu webgl2 hoặc mất drawing context thì bàn 2d thay thế vẫn chơi được (`req-cli-018`).

## stack

| lớp | công nghệ | lý do |
| --- | --- | --- |
| build | vite + typescript strict | nhanh, esm, code splitting |
| ui | react 19 + tailwind css 4 | component đơn giản, style bằng utility |
| 3d | three.js trực tiếp (`threeBoardRuntime.ts`) | một vòng lặp render, không thêm lớp reconciler |
| icon | lucide-react | icon nhẹ, nhất quán |
| font | `@fontsource/be-vietnam-pro`, `@fontsource/jetbrains-mono` | tự host, không phụ thuộc mạng |
| i18n | module `src/i18n` tự viết | vi/en/ru, không cần thư viện |
| state | react state trong `App`, `useGameSession`, `useOnlineRoom` | state ván nhỏ và đi qua một chiều |
| pwa | workbox qua `vite-plugin-pwa` | precache shell và asset |
| test | script node (`node tests/*.test.mjs` dùng `node:assert/strict` + hàm `check()` tự viết), `tsx --test` cho ssr (`standings.test.tsx`), `@playwright/test`, `@axe-core/playwright` | unit, coverage lcov, e2e, a11y (không dùng test runner ngoài) |
| lint | `oxlint` (`.oxlintrc.json`, `--deny-warnings`) | kiểm tĩnh độc lập với `tsc` (DIA-164, adr-0049) |
| transport | WebSocket + `fetch` (`netClient.ts`, `useOnlineRoom.ts`) | server-authoritative, không cần thư viện query |

## kiến trúc

```
flowchart TB
    subgraph ui["ui layer"]
      l["lobby / setup / result / settings"]
      h["hud: lượt, đồng hồ, xúc xắc, chat"]
    end
    subgraph scene["3d layer"]
      b["boardScene"]
      p["pieces (instanced)"]
      d["dice"]
      m["mascots (lobby/hud)"]
      fx["effects"]
    end
    subgraph core["core"]
      t["transport: ws + rest"]
      st["match state (react hooks)"]
      en["engine (src/game/rules.ts)"]
      an["three.js animation tracks"]
      of["offline engine (bot/local)"]
    end
    t -->|event / snapshot| st
    st --> en
    en --> st
    st --> ui
    st --> an
    an --> scene
    ui -->|intent| t
    of --> st
```

nguyên tắc:

1. một chiều: `transport → store → view`. view không gọi transport trực tiếp mà qua action.
2. **server là chân lý**: store chỉ chứa state đã xác nhận; dự đoán nằm ở lớp animation, không ở store.
3. engine mirror chỉ để đánh dấu nước hợp lệ và kiểm tra snapshot, không quyết định kết quả.
4. chế độ bot và tại chỗ dùng **cùng** `src/game/rules.ts`; bot chọn nước bằng `chooseBotChain` chạy đồng bộ trên main thread với `setTimeout` độ trễ 600–900 ms (không web worker — quyết định chính thức ở adr-0049; cổng p95 chọn nước ≤ 5 ms ở test-sim-003).
5. không có business logic trong component.

## cấu trúc module

| module | trách nhiệm | được phụ thuộc vào | không được phụ thuộc vào |
| --- | --- | --- | --- |
| engine | luật chơi (11) | — | react, three.js, net |
| ui | màn hình, i18n | engine | three.js |
| scene | cảnh 3d (22) | engine, mascots | net |
| mascots | hình học 12 linh vật, một module mỗi con (22) | kit dùng chung, three.js | engine, ui, net |
| net | kết nối online (v1.1, 30) | engine | react, three.js |
| game | hình học bàn, danh mục 12 con giáp (`boardGeometry`, `characters`) | — | react, three.js |
| scene | cảnh 3d: bàn, xúc xắc, vật liệu, linh vật GLB và builder, boot, ảnh chụp (22) | engine, mascots, game | net |
| components | màn hình và widget: `ScreenOverlays`, `PlayingHud`, `GameModals`, `BootScreen`, `BoardFallback`, `CharacterSelector`, `DiceTray`, `RulesModal`, `RecordsModal`, `ReplayModal`, `ErrorBoundary`, `HorsePiece`, `LanguageSwitcher`, `SeatShapeBadge`, `GameIconPicture` | ui, scene | engine |

chiều phụ thuộc một hướng: ui và scene gọi engine, engine không gọi lại. net chỉ chuyển message thành command và event, không chứa luật. mascots là lá: không module nào bị nó gọi ngược, và nó không biết luật.

### hợp đồng giữa ui và cảnh 3d

`ThreeBoardCanvas` là biên duy nhất giữa react và cảnh. nó nhận dữ liệu đã xác nhận và phát ý định lên, không tự sửa state:

| nhóm | trường | chiều |
| --- | --- | --- |
| chế độ cảnh | `sceneMode`: `BOOT`, `SHOWCASE`, `PLAYING`, `VICTORY` | ui → cảnh |
| dữ liệu ván | `gameState`, `seatCharacters`, `legalMoves`, `canHumanAct` | store → cảnh |
| lựa chọn | `selectedHorse`, `selectedDieFilter` | ui → cảnh |
| tín hiệu | `rollSignal`, `cameraResetSignal`, `cameraLocked`, `zoomSignal`, `exportImageSignal` | ui → cảnh |
| ý định | `onRollDice`, `onSelectHorse`, `onExecuteMove`, `onAmbiguousMove` | cảnh → ui |
| vòng đời | `onSceneReady`, `onUnavailable` (`no-webgl` \| `context-lost`) | cảnh → ui |

- `legalMoves` do engine tính; `useGameSession` gom chúng theo ô đích bằng `groupMovesByDestination` (khóa `toZone:toProgress`). `onSelectHorse` của cảnh chỉ báo ý định chọn quân; ui quyết định: quân có một đích thì `handleExecuteMove` ngay, có từ hai đích thì giữ quân ở trạng thái chọn (`selectedHorse`) để cảnh vẽ vòng sáng các đích và `onExecuteMove` từ vòng được chọn mới đi. `PlayingHud` không hiển thị hàng nút gợi ý nước đi phía trên thanh xúc xắc và cảnh không kiểm luật (nguyên tắc 3).
- cảnh chỉ vẽ vòng sáng ô đích khi quân đang chọn có từ hai đích trở lên (`destGroups.size < 2` thì bỏ qua); bàn phím `1`–`4` chọn quân, `enter` xác nhận vòng đang chọn.
- `onAmbiguousMove` vẫn có trong hợp đồng `ThreeBoardCanvas` nhưng cảnh không còn gọi; bảng chọn cách đi theo xúc xắc không còn xuất hiện khi chạm bàn (adr-0045).
- `rollSignal` lấy từ `useGameSession` ở ván local/bot, và từ `useOnlineRoom` ở ván online: hook online tăng một bộ đếm riêng khi `snapshot` cùng batch `rolled` tới (adr-0044), nên xúc xắc 3d lăn cả ở phòng online; `App.tsx` chọn nguồn theo `isOnlineMatch` (adr-0046).
- tiếng lắc xúc xắc ở ván online cũng do `useOnlineRoom` phát: `onEvent('rolled')` gọi `soundFx.playDiceRoll()` cho mọi ghế (adr-0046). `handleOnlineRoll` chỉ gọi `soundFx.unlock()` rồi gửi lệnh tung; `handleRoll` không gọi `localHandleRoll` khi online nên tiếng không phát đôi. `moved`/`rolled` của server mang thêm `kind`/`toZone`/`finishes`/`skipped` để `useOnlineRoom` phát `hop`, `deploy`, `kick`, `finishSlot`, `noMoves` cho mọi ghế như ván local (docs/30).
- `exportImageSignal` dùng cho ảnh chia sẻ; không ảnh hưởng state ván.
- linh vật nạp từ GLB qua `zodiacGlbModels`; cảnh chỉ gọi `createCharacterPiece` và không biết quân đến từ GLB hay builder thủ tục.
- màn kết quả online không có màn hình riêng: `useOnlineRoom` giữ `lastMatchEnded`, `App` suy ra ván đã kết thúc từ snapshot và dựng lại `VictoryModal` (vẫn ở screen `playing`, `PlayingHud` bị ẩn) với `serverStandings` do `serverStandingsToRows` trong `src/game/onlineStandings.ts` ghép từ `matchended.standings` và metadata ghế của snapshot (`req-proto-016`). Nếu reconnect chỉ còn snapshot `ENDED` mà không có lại `matchended`, rows cục bộ được dùng thay.
- khi cảnh báo không dùng được (`onUnavailable` với `no-webgl` hoặc `context-lost`), `App` thay toàn bộ khối cảnh bằng `BoardFallback.tsx`: bàn 2d vẽ bằng svg từ `boardGeometry`, vẫn liệt kê ô đích và gửi đúng `handleRoll`/`handleExecuteMove` của session đang chạy, kèm nút thử lại 3d (`req-cli-018`). đây là ngoại lệ có chủ đích của quy tắc "không hiển thị hàng nút gợi ý nước đi": hết đường chạm trên bàn 3d thì danh sách nước là cách duy nhất để đi tiếp, và nó chỉ tồn tại khi bàn 3d vắng mặt. ván online dùng cùng khối vì `legalMoves` và `canHumanAct` lấy từ snapshot server. Bốn điều khiển chỉ dành cho cảnh 3d (khoá góc nhìn, đặt lại góc nhìn, zoom, xuất ảnh bàn cờ) bị ẩn khi bàn 2d đang hiện vì không có ai tiêu thụ tín hiệu của chúng.

## quản lý state

| state | nằm ở đâu | vòng đời |
| --- | --- | --- |
| trạng thái ván | `match state` (react hooks trong `App`/`useOnlineRoom`), chỉ state đã xác nhận | từ `matchstarted` đến khi rời màn hình kết quả |
| hàng đợi animation | lớp animation, không vào store | mỗi event một mục, tua nhanh nếu trễ |
| trạng thái giao diện | store riêng của màn hình | theo màn hình |
| cài đặt người dùng | `localStorage` | đến khi người dùng đổi |
| lịch sử 30 ván gần nhất | `localStorage`, chỉ ván bot và tại chỗ | vòng cuốn, xoá ván cũ nhất |

`store.apply(event)` **must** thuần và nhanh (< 1 ms), không đụng dom. ui số (đồng hồ, lượt) cập nhật ngay; hiệu ứng chạy sau, có thể trễ.

## đồng bộ trạng thái

### khởi động online

```
1. hello { roomCode, intent, resumeToken?, guestId?, rulesVersion }
2. welcome { seat, seq, snapshot? }
3. nếu có snapshot: store.hydrate(snapshot) rồi render ngay
4. áp dụng event theo seq
```

ui **must** dựng được từ snapshot đơn thuần, không cần replay trước đó.

### áp dụng event

```
function onEvent(e: ServerEvent) {
  if (e.seq !== store.lastReceivedSeq + 1) {
    transport.requestSnapshot(store.lastReceivedSeq);
    return;
  }
  store.apply(e);
  animation.enqueue(e);
}
```

- animation đang chạy mà event mới đến: xếp hàng và tua nhanh animation cũ, tối đa 1 giây.
- không có optimistic move: nước đi chỉ hiện sau khi server xác nhận.

### lệnh và epoch

- store giữ `controllerEpoch` và `rollId` hiện tại của ghế mình.
- `roll`, `move`, `take_control` gửi kèm epoch; `move` gửi kèm `rollId`.
- nhận `stale_controller_epoch` hoặc `stale_roll` → xin snapshot, **không** tự gửi lại.

### ui trạng thái ghế

- hiển thị đúng bốn trường từ `seatstatechanged` hoặc `snapshot`.
- không tự suy ra "đã chuyển bot" từ đồng hồ cục bộ.
- `controller = bot` và `humanStatus != forfeited`: hiện nút "lấy lại quyền điều khiển".
- `humanStatus = forfeited`: chỉ hiện kết quả, không cho vào lại.

## chế độ bot và local

- toàn bộ ván chạy cục bộ bằng `src/game/rules.ts` trên main thread của web app (không web worker, adr-0049); không gọi mạng.
- bot đi theo mức đã chọn (12); độ trễ 600–900 ms (`BOT_ACTION_DELAY_MIN_MS`/`BOT_ACTION_DELAY_MAX_MS` ở `src/game/bot.ts`), tắt được qua `botDelayEnabled` khi chạy simulation.
- guest id là uuid v4 lưu trong `localStorage`.
- lưu lịch sử 30 ván gần nhất và thành tích trên thiết bị; không đồng bộ lên server.
- chuyển lượt trong ván tại chỗ không có đồng hồ và không có màn hình chờ.

## lưu cục bộ

| khóa | nội dung | phiên bản schema | xóa khi |
| --- | --- | --- | --- |
| `guestId` | uuid v4 định danh khách | 1 | người dùng xoá dữ liệu trình duyệt |
| `settings` | ngôn ngữ, âm thanh, tay trái, mức chất lượng | 1 | người dùng đặt lại |
| `history` | 30 ván gần nhất: chế độ, kết quả, thời lượng | 1 | vòng cuốn |
| `achievements` | thành tích trên thiết bị | 1 | người dùng đặt lại |
| `seedCommitment` | cam kết seed của ván online đang chơi (30) | 1 | ván kết thúc |

mọi khóa có `version`; gặp version lạ thì bỏ dữ liệu và ghi lại từ đầu thay vì đoán. không đưa resume token vào url, chat hay log; từ risk-016 resume token ghế online nằm trong cookie `HttpOnly` (`zl_resume`) nên JavaScript không đọc được, `localStorage` chỉ giữ mã phòng (`zodiacludo.online.resume.v1` chỉ có `roomCode`); access token tài khoản chỉ giữ trong bộ nhớ và refresh token nằm trong cookie `httpOnly` (v1.2, 40).

trong bản hiện tại của repo, các khóa `localStorage` thực tế đang dùng gồm: `zodiacludo.profile.v1` (hồ sơ, thống kê, lịch sử tối đa 30 ván và replay), `zodiacludo.guestId.v1` (guest id UUID v4), `zodiacludo_characters` (nhân vật đã chọn), `zodiacludo.lang` (ngôn ngữ), `zodiacludo.turnHandoff` (bật/tắt màn chuyển lượt pass-and-play), `zodiacludo_muted` (trạng thái tắt tiếng trong `src/utils/sound.ts`, mặc định tắt trên mobile) và `zodiacludo.online.resume.v1` (chỉ mã phòng để hiện nút vào lại, token nằm trong cookie HttpOnly), `zodiacludo.qualityTier` (mức chất lượng cảnh, `src/perf/qualityGovernor.ts`) và `zodiacludo.onboarding.v1` (đã xem hướng dẫn nhập môn lần đầu, `src/onboarding/onboarding.ts`).

## pwa và offline

| tài nguyên | chiến lược cache | cách cập nhật phiên bản |
| --- | --- | --- |
| shell (html, js shell/lazy màn hình, css, woff2, icon manifest) | precache (không gồm `.woff` cũ, social preview, game-icon và JPEG fallback không dùng khi chạy; giữ `apple-touch-icon.png` cùng cặp `404.html` + `spa-fallback.js` cho icon iOS và deep link offline) | bản mới chờ, hiện "có bản mới" rồi `skipWaiting` khi người dùng đồng ý |
| 3 chunk 3D lazy (`ThreeBoardCanvas`, `zodiacModels`, `clayEarthBootScene`) | runtime `CacheFirst` 30 ngày (`zodiac-lazy-3d-js`), nạp lại sau khi SW kiểm soát trang để lần tải đầu vẫn offline | theo hash tên file, `ignoreVary` |
| 12 mô hình GLB | runtime `CacheFirst` 30 ngày (`zodiac-glb-cache`), khoá theo `?v=<buildId>` (DIA-168) | theo hash tên file + build id |
| texture và asset phụ | `stale-while-revalidate`, 30 ngày | theo hash |
| api rest | `networkOnly` | không cache |
| websocket và snapshot | **không cache** | — |

- online **must** có mạng; mất mạng thì hiện `reconnecting` (20).
- bản đặc tả client có một dòng "không hỗ trợ chơi offline" mâu thuẫn với mục tiêu offline ở §1 của chính nó và với 01 §4. tài liệu này hiểu là **không chơi online khi offline**; ván bot và ván tại chỗ vẫn chạy offline.
- service worker **must not** cache response websocket hay snapshot.
- manifest: `display: standalone`, `orientation: portrait`, theme color theo ghế.
- cài đặt: `beforeinstallprompt` trên android, hướng dẫn thủ công trên ios.

## build và hosting

- build tĩnh, deploy bằng github actions lên `gh-pages` hoặc artifact pages (41).
- `base` của vite theo tên repo; mọi asset dùng đường dẫn tương đối.
- spa fallback: `public/404.html` + `public/spa-fallback.js` chuyển deep link về gốc `/zodiacludo/` giữ `?room=` và hash (`test-e2e-034`, risk-004).
- `apiBase` và `wsBase` lấy từ biến build (`VITE_API_BASE`, `VITE_WS_BASE`); đây không phải secret.
- github pages **must not** chứa: khóa ký, client secret, service token, thư mục `key/`.
- csp: pages không cho custom header, nên dùng `<meta http-equiv="content-security-policy">` với `default-src 'self'`, `connect-src` tới worker, `img-src` và `media-src` cho asset. giới hạn của cách này (không bảo vệ được `frame-ancestors`, không áp cho response không phải html) ghi ở 40.

## kết nối online

lớp `net` chỉ tồn tại từ v1.1; message, `seq`, snapshot và reconnect ở 30; vòng đời phòng ở 31.

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-cli-001 | stack react 19, typescript strict, vite, three.js trực tiếp, tailwind css 4 (adr-0001, adr-0049) | test-unit-090, test-e2e-001 |
| req-cli-002 | deploy tĩnh trên github pages, không chứa secret | test-sec-001 |
| req-cli-013 | chỉ dẫn nước hợp lệ; chặn nước sai kèm lý do từ engine | test-e2e-004 |
| req-cli-014 | đi quân một chạm, không hỏi xác nhận | dự kiến: e2e-012 |
| req-cli-015 | hiển thị đúng bốn trạng thái kết nối | test-e2e-007 |
| req-cli-016 | hiện nút lấy lại quyền khi bot điều khiển | test-e2e-009 |
| req-cli-017 | bot và tại chỗ chạy offline sau lần tải đầu | test-e2e-005 |
| req-cli-018 | mất webgl hoặc mất drawing context thì bàn 2d thay thế vẫn tung và đi được, kèm nút thử lại 3d | test-e2e-032 |

ngân sách bundle (shell ≤ 300 kb JS gzip, 3d tải trễ ≤ 400 kb JS gzip, mỗi mô hình ≤ 150 kb) là `req-ops-008`, kiểm bằng `test-perf-002`; chi tiết ở 22 và 41. gate `check:bundles` chỉ tính JS gzip; css/font/tổng asset chỉ in tham khảo.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | thêm module `mascots` vào cấu trúc module | openhands |
| 2026-12-20 | điền mục tiêu, stack, kiến trúc, state, đồng bộ trạng thái, bot và local, lưu cục bộ, pwa, build và hosting, bảy yêu cầu | openhands |
| 2026-12-20 | thêm module `game`, `scene`, `components` và hợp đồng `ThreeBoardCanvas` giữa ui và cảnh 3d | openhands |
| 2026-12-21 | cập nhật danh sách component (`PlayingHud`, `ScreenOverlays`, `GameModals`, `ReplayModal`, `ErrorBoundary`) và ghi rõ chọn nước trực tiếp trên bàn 3d (bỏ hàng chip gợi ý nước đi) | diaryofagianna |
| 2026-12-21 | bổ sung các khóa `localStorage` thực tế của bản local hiện tại, bao gồm `co_ca_ngua_muted` từ `src/utils/sound.ts` | diaryofagianna |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | ghi `groupMovesByDestination`, đi ngay khi quân có một đích, chọn đích bằng vòng sáng khi có nhiều đích; `onAmbiguousMove` không còn được cảnh gọi (adr-0045) | diaryofagianna |
| 2026-12-22 | cập nhật hiện trạng client v1.2.0: lịch sử local tối đa 30 ván (`MAX_HISTORY`), danh sách đầy đủ khóa `localStorage` (`zodiacludo.guestId.v1`, `zodiacludo_characters`, `zodiacludo.online.resume.v1`, `zodiacludo_muted` thay tên cũ), access token trong bộ nhớ + refresh cookie `httpOnly` | diaryofagianna |
| 2026-12-22 | `rollSignal` của ván online lấy từ `useOnlineRoom` (tăng khi snapshot cùng batch `rolled`), `App.tsx` chọn theo `isOnlineMatch`; xúc xắc 3d lăn ở phòng online (adr-0046) | diaryofagianna |
| 2026-12-22 | tiếng lắc xúc xắc online do `useOnlineRoom.onEvent('rolled')` phát (`soundFx.playDiceRoll()`), `handleOnlineRoll` chỉ `unlock()`; âm khác của local chưa có ở online (adr-0046) | diaryofagianna |
| 2026-12-23 | đồng bộ tài liệu với code: react 19 + tailwind, three.js trực tiếp (không r3f/drei/gsap/zustand/i18next/tanstack/vitest), engine là `src/game/rules.ts`, bot chạy main thread với setTimeout 620–880 ms | diaryofagianna |
| 2026-12-24 | ghi rõ ngân sách bundle 300/400 kb chỉ tính JS gzip (css/font/tổng asset chỉ tham khảo) cho khớp `check:bundles` | diaryofagianna |
| 2026-12-24 | thêm `BoardFallback.tsx` (bàn 2d tung và đi được khi thiếu WebGL2 hoặc mất drawing context, `req-cli-018`), luồng kết quả online trong `GameModals.tsx` vẽ theo `matchended.standings` qua `src/game/onlineStandings.ts`, menu tạm online nối đúng luồng `leave`/forfeit | diaryofagianna |
| 2026-12-25 | sửa số độ trễ bot cho khớp hằng số sau DIA-70 (`de62ad1`): 620–880 ms → 600–900 ms, nêu thêm `BOT_ACTION_DELAY_MIN_MS`/`BOT_ACTION_DELAY_MAX_MS` và cờ tắt trễ `botDelayEnabled`; comment tương ứng trong `src/hooks/useGameSession.ts` cũng sửa theo, dòng lịch sử 2026-12-23 giữ nguyên vì ghi lại trạng thái lúc đó | diaryofagianna |
| 2026-12-25 | `req-cli-014` và `req-cli-017` hạ `test-e2e-012`/`test-e2e-005` xuống `dự kiến:` theo đúng ô danh mục 50; bảng vào phạm vi `check:trace:audit` | diaryofagianna |
| 2026-12-25 | DIA-82 (adr-0049): stack bổ sung oxlint và ghi đúng runner script node + `assert`/`check()`; chốt bot/local chạy main thread không web worker; `req-cli-001` gán thêm test-unit-090. DIA-139/DIA-17: cập nhật khóa `localStorage` (`zodiacludo.qualityTier`, `zodiacludo.onboarding.v1`) và sửa mô tả resume token sang cookie HttpOnly (`risk-016`) | diaryofagianna |
| 2026-12-26 | DIA-186: precache PWA bỏ `.woff` và 3 chunk 3D lazy (chuyển sang runtime cache `zodiac-lazy-3d-js` + warm-up lần tải đầu), bỏ ảnh/asset không dùng khi chạy app khỏi precache (giữ icon manifest PNG), sửa route GLB khớp `?v=<buildId>`; `req-cli-017` có `test-e2e-005` | diaryofagianna |
| 2026-12-26 | DIA-186 (sau review): thu hẹp phạm vi loại khỏi precache xuống đúng ảnh không dùng khi chạy — `apple-touch-icon.png` và cặp `404.html` + `spa-fallback.js` trở lại precache; số đo mới ở `22` | diaryofagianna |
