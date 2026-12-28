# 02 · architecture overview

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 01, 03, 11, 30, 32 | adr-0001, adr-0004, adr-0009, adr-0027, adr-0049 | 2026-12-25 |

> mục đích: cho cái nhìn tổng về các phần của hệ thống và cách chúng nối với nhau.
> ngoài phạm vi: chi tiết từng phần (xem 11, 21, 30, 32), luật chơi (xem 10).

tài liệu này chỉ vẽ C4 mức 1 và 2 và ghi những ràng buộc chi phối mọi phần khác. mọi yêu cầu sống ở 01 và ở các tài liệu miền, không phát biểu lại ở đây.

## C4 mức 1: bối cảnh

```
flowchart LR
    player["người chơi"] -->|"https, wss"| sys["zodiac ludo"]
    host["chủ phòng"] --> sys
    ops["người vận hành"] -->|"wrangler, d1, log"| sys
    sys -->|"phát hành tĩnh"| pages["github pages"]
    sys -->|"compute, lưu trữ"| cf["cloudflare: workers, durable object, d1"]
```

| tác nhân bên ngoài | dùng để | kênh | ghi chú |
| --- | --- | --- | --- |
| người chơi | chơi bot, tại chỗ, phòng online | https và wss từ trình duyệt | không cần cài đặt; pwa là tuỳ chọn |
| chủ phòng | tạo phòng, chọn thiết lập, bắt đầu ván | như người chơi | quyền host chuyển khi host rời (31) |
| người vận hành | deploy, xem log, xử lý báo cáo | `wrangler`, d1, log của cloudflare | không có bề mặt quản trị trên web |
| github pages | phục vụ shell và asset tĩnh | https | không giữ secret, không chạy websocket |
| cloudflare | chạy worker, durable object, d1 | nội bộ nền tảng | gói miễn phí là ràng buộc chi phí |

hệ thống **must not** phụ thuộc vào dịch vụ nào khác ngoài hai nền tảng trên.

## C4 mức 2: container

```
flowchart TB
    subgraph browser["trình duyệt"]
      web["web app: react 19, three.js, tailwind, react hooks (main thread: bot + ván local)"]
      sw["service worker: precache shell và asset"]
    end
    subgraph edge["cloudflare"]
      api["api worker: định tuyến, origin, replay"]
      room["room durable object: một mỗi phòng"]
    end
    data[("d1: matches, match_events, accounts, leaderboard, reports")]
    rules["src/game/rules.ts: engine typescript thuần, dùng chung"]
    web -->|"wss"| api
    api --> room
    room -->|"chép khi kết thúc"| data
    api -->|"đọc replay"| data
    web --> sw
    rules --- web
    rules --- room
```

| container | công nghệ | trách nhiệm | state | tài liệu |
| --- | --- | --- | --- | --- |
| web app | react 19, typescript strict, vite, three.js trực tiếp, tailwind css 4 | hiển thị, thu ý định, đồng bộ event; chạy ván bot/tại chỗ và chọn nước bot trên main thread | react hooks chứa state đã xác nhận (online) hoặc state ván cục bộ | 21, 20, 22 |
| service worker | workbox qua `vite-plugin-pwa` | precache shell và asset, cập nhật có nhắc | cache của trình duyệt | 21 |
| api worker | cloudflare worker | định tuyến mã phòng, kiểm `origin`, phục vụ replay | không giữ state | 30, 32, 40 |
| room durable object | durable object sqlite | luật, thứ tự, đồng hồ, bot tiếp quản, persist | event log và snapshot của một ván | 11, 31, 32 |
| d1 | sqlite của cloudflare | read model: lịch sử, replay 30 ngày, tài khoản, bảng điểm, báo cáo | dữ liệu lâu dài | 33 |
| `src/game/rules.ts` | module typescript thuần trong repo (không phải package riêng) | toàn bộ luật và rng, không i/o, không import react/three | không có | 10, 11 |

nguyên tắc xuyên suốt:

1. **một bộ luật, hai môi trường chạy**: cùng module `src/game/rules.ts` chạy trong room do (server) và trong web app (ván bot/tại chỗ và mirror đánh dấu nước hợp lệ online, 11). Bot cục bộ chọn nước bằng `chooseBotChain` (`src/game/bot.ts`) trên main thread của web app, không dùng web worker (adr-0049).
2. **server là nguồn sự thật** khi có mạng; client chỉ hiển thị state đã xác nhận (21).
3. **không có state ván online ngoài room do**; d1 chỉ là read model (32).
4. **pages không giữ secret**; mọi thao tác đặc quyền ở worker (40).

## ràng buộc

| ràng buộc | hệ quả | nguồn |
| --- | --- | --- |
| github pages chỉ phục vụ file tĩnh | không ssr, không header tuỳ biến, spa fallback bằng `404.html`, csp đặt bằng thẻ meta | 21, 40 |
| cloudflare gói miễn phí | 100 phòng đồng thời, hibernation bắt buộc, d1 chỉ dùng sau khi ván kết thúc. **a-001 đã bác cho tải liên tục** (`test-perf-004`, 2026-12-26): mỗi khung client ghi 2 rows written nên 100 phòng × 40 khung/phút vượt hạn mức 100.000/ngày sau 12,5 phút; quyết định (workers paid, hạ trần, hay giảm lượng ghi) chờ owner chốt ở `41` và `61` | 32, 41 |
| webgl2 cho cảnh 3d | thiếu webgl2 hoặc mất drawing context thì bàn 2d thay thế vẫn tung và đi được (`req-cli-018`), không phải màn cảnh báo chặn chơi | 21, 22 |
| không có server tự dựng | không job nền riêng, không hàng đợi riêng; mọi việc định kỳ dùng cron của worker | 32 |
| không tài khoản ở v1.0 và v1.1 | quyền sở hữu ghế bằng resume token, không bằng danh tính | 30, 31 |
| ba ngôn ngữ ngay từ v1.0 | font phải đủ dấu tiếng việt và cyrillic, kể cả trong texture | 20, 22 |

## mục tiêu chất lượng

| # | mục tiêu | thang đo | ngưỡng | kiểm bằng |
| --- | --- | --- | --- | --- |
| 1 | vào chơi nhanh trên mạng di động | tti trên 4g | ≤ 3 s | test-perf-002 |
| 2 | khung hình đủ mượt trên máy tầm trung | fps | ≥ 30 fps đầy đủ hiệu ứng; ≥ 60 fps khi khoá camera và tắt bóng đổ | test-perf-002 |
| 3 | một lượt đi phản hồi nhanh khi chơi online | độ trễ event p95 | ≤ 300 ms | đo k6 ngoài repo: p95 19 ms, 100 phòng (61 exempt-001) |
| 4 | ván online chịu được rớt mạng ngắn | tỷ lệ reconnect thành công | ≥ 99% | test-e2e-007 |
| 5 | dịch vụ ổn định | command thành công | ≥ 99.5% | 41 |
| 6 | không mất event | `seq` liên tục, không lỗ hổng | 0 lỗ hổng | test-prop-006 |
| 7 | công bằng kiểm chứng được | event log dựng lại khớp `matchended` | 100% | test-prop-008; test-e2e-013 (v1.2, adr-0042) |
| 8 | chi phí trong gói miễn phí | số phòng đồng thời | 100 phòng | test-perf-004 |
| 9 | tiếp cận được | wcag 2.1 aa | 0 vi phạm serious hoặc critical | test-a11y-001 |
| 10 | hiểu được với người mới ở ba ngôn ngữ | khung hình và ngôn ngữ | 5 khung hình × 3 ngôn ngữ, không tràn | test-i18n-002 |

mục tiêu 1, 2, 3, 9 và 10 chặn merge; 4, 5, 7 và 8 chặn release (50).

> *trạng thái thực thi v1.0 (đã quyết):* ngân sách bundle (`ac-28` / `check:bundles`), snapshot hiệu năng thiết bị thật (`check:perf-snapshots`, DIA-85) và ma trận truy vết (`check:trace`) chạy trong CI. mục tiêu 9 (axe AA: 0 serious/critical, 44 px, tương phản) và 10 (5 khung hình × 3 ngôn ngữ) đã xanh trong CI qua playwright. mục tiêu 1 có proxy TTI 1250 ms (1,25 s) trên mạng 4G giả lập (`measure:perf`, dưới 3 s); home hiển thị sau 8061 ms (8,06 s) vì cố ý giữ màn hình boot 5,6 s. mục tiêu 2 (fps thiết bị thật) được miễn trừ CI theo `exempt-002` ở `61`, đã đo và đóng ngày 2026-12-23 theo `pc-002`; `risk-002` cho phân khúc điện thoại tầm thấp đóng ngày 2026-12-24 (Samsung Galaxy S10+ build `aabe6853075f`: 109 draw call, 59,88 fps ≥ 30 ở mức `cao`). mục tiêu 3 (p95 online) được miễn trừ cho v1.0 theo `exempt-001` vì thuộc backend v1.1 (`ONLINE_ENABLED = false`); **đã đo và đóng ở v1.1** (2026-12-21): p95 19 ms ≤ 300 ms trên Worker/D1 thật, 100 phòng k6. Bundle là `ac-28`, không phải mục tiêu #3.

## runtime view

### chơi với bot (không cần mạng)

```
người chơi mở app
  → service worker trả shell từ cache
  → web app khởi tạo ván cục bộ bằng `src/game/rules.ts` ngay trên main thread (không web worker)
  → bot chọn nước bằng `chooseBotChain` (`src/game/bot.ts`) sau độ trễ 600–900 ms (`setTimeout`) rồi web app áp move bằng `src/game/rules.ts`
  → web app cập nhật state qua react hooks và chạy animation three.js
  → kết thúc: lưu vào lịch sử cục bộ (`localStorage`), không gọi mạng
```

- không có request nào tới worker hay d1.
- xúc xắc sinh trong `src/game/rules.ts` (`apply` lệnh `roll`) bằng pcg32 với seed cục bộ trên main thread (11); không có cam kết seed vì không có ai để chứng minh.
- lần chạy đầu cần mạng để tải shell và asset; sau đó chạy được offline (adr-0027, adr-0049).

### tạo phòng

```
chủ phòng mở app
  → gửi hello { intent: create, rulesVersion }
  → api worker: kiểm origin, chuẩn hoá mã, idFromName(roomCode)
  → room do: chưa tồn tại → tạo, cấp ghế 0, cấp resume token, phase = lobby
  → do trả welcome { seat, roomCode, resumeToken }
  → chủ phòng chia sẻ mã hoặc liên kết
  → người khác gửi hello { intent: join } → do cấp ghế trống
  → ghế chưa có người thật được bot lấp trước khi bắt đầu
  → chủ phòng bấm bắt đầu → phase = active, phát matchstarted
```

- `create` trên mã đã tồn tại trả `room_exists`; `join` trên mã chưa có trả `room_not_found`; do không ghi gì khi từ chối (30, 31).
- mã phòng không tra qua kv hay d1 (ADR-0024).

### đi một lượt

```
client gửi roll { controllerEpoch }
  → do kiểm epoch, kiểm lượt, sinh xúc xắc từ seed của ván (11)
  → do ghi event rolled, commit, phát rolled { seq }
  → client áp event, chạy animation xúc xắc, đánh dấu nước hợp lệ
client gửi move { pieceId, rollId, controllerEpoch }
  → do kiểm luật bằng `src/game/rules.ts`, áp dụng
  → do ghi event moved, commit, phát moved { seq }
  → client áp event, chạy animation quân
  → do đặt alarm cho deadline lượt kế tiếp
```

- broadcast chỉ sau commit (32).
- client không quyết định giá trị xúc xắc và không gửi nước đi trước khi có `rollId` (30).

### reconnect

```
mất kết nối
  → client chuyển reconnecting, thử lại theo backoff tới 60 giây (ADR-0029)
  → do: sau 45 giây không khung hợp lệ → humanStatus = disconnected, bắt đầu giữ chỗ
  → sau 60 giây nữa không resume hợp lệ → controller = bot, botReason = disconnect
client mở lại kết nối
  → hello { intent: resume, resumeToken, lastSeq }
  → do so lastSeq với seq hiện tại
       còn trong log → phát các event thiếu
       quá cũ hoặc thiếu → phát snapshot
  → client hydrate và render ngay
người chơi bấm lấy lại quyền
  → take_control { controllerEpoch } → do tăng epoch, trả quyền từ lần tung kế tiếp
```

- client không tự suy ra "đã chuyển bot" từ đồng hồ cục bộ (21).
- resume token là bằng chứng sở hữu ghế duy nhất (ADR-0023).

## deployment view

```
flowchart LR
    dev["dev: vite và wrangler dev"] --> pr["pr: preview pages, worker preview"]
    pr --> main["main: gate xanh"]
    main --> pages["github pages: shell và asset"]
    main --> wk["cloudflare worker: api và room do"]
    wk --> d1["d1: prod"]
    pr --> d1p["d1: preview, tách biệt"]
```

| phần | nơi chạy | phát hành bằng | ghi chú |
| --- | --- | --- | --- |
| shell và asset | github pages | github actions, artifact pages | đường dẫn tương đối, `base` theo tên repo |
| api worker và room do | cloudflare | `wrangler deploy` | cùng một worker, do là namespace |
| d1 | cloudflare | `wrangler d1 migrations apply` | chỉ thêm cột hoặc bảng trong một release (33) |
| cron dọn dẹp | cloudflare cron trigger | cùng worker | xoá replay hết hạn, báo cáo cũ (33) |

- ba môi trường `dev`, `preview`, `prod`; chi tiết và rollback ở 41.
- không có vùng dự phòng: mất region thì ván đang chơi mất kết nối, rto 1 giờ (32).

## những gì không có trong kiến trúc

| không có | vì sao | nếu sau này cần |
| --- | --- | --- |
| ssr hoặc máy chủ render | pages chỉ phục vụ file tĩnh | phải đổi nền tảng, mở adr mới |
| matchmaking, bạn bè, giải đấu | ngoài phạm vi sản phẩm (ADR-0035) | mở adr mới và sửa 01 §4 |
| r2 hoặc kv | d1 đủ cho 30 ngày replay; kv không đảm bảo nhất quán cho mã phòng | thêm khi có nhu cầu thật |
| bề mặt quản trị trên web | kiểm duyệt làm trực tiếp trên d1 | cần đặc tả riêng, có mfa |
| ứng dụng native | chỉ web (21) | ngoài phạm vi |
| chế độ khán giả | chưa có nhu cầu, thêm tải và rủi ro riêng tư | cần adr mới |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | viết C4 mức 1 và 2, ràng buộc, mười mục tiêu chất lượng có thang đo, bốn kịch bản runtime, deployment view, danh sách phần không có trong kiến trúc | openhands |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-24 | sửa giới hạn webgl2: thiếu webgl2 hoặc mất drawing context không còn chặn chơi, bàn 2d thay thế vẫn tung và đi được (`req-cli-018`) | diaryofagianna |
| 2026-12-25 | mục tiêu 3/6/7/8 không còn ghi id chưa tồn tại: `test-perf-001`, `test-prop-006`, `test-prop-008`, `test-perf-003` chuyển thành `dự kiến:` (mục 7 vẫn giữ `test-e2e-013` cho v1.2); bảng vào phạm vi `check:trace:audit` | diaryofagianna |
| 2026-12-25 | DIA-82 (adr-0049): đồng bộ C4 mức 2 và runtime view với mã thật — bỏ container web worker bot và package `@zodiac/rules`, dùng react hooks + three.js trực tiếp + tailwind, engine tại `src/game/rules.ts` dùng chung cho web app và room do, bot local chạy main thread với độ trễ 600–900 ms | diaryofagianna |
| 2026-12-26 | DIA-141: mục tiêu 8 (chi phí gói miễn phí) kiểm bằng `test-perf-004` thay cho `dự kiến: perf-003` — `tests/assumptions.test.mjs` đo rows written/khung trên `RoomDurableObject` thật và kết luận a-001 sai cho tải liên tục (12,5 phút hết hạn mức ở 100 phòng, xem `61` và `41`); ràng buộc "cloudflare gói miễn phí" ghi kèm kết luận bác bỏ này | diaryofagianna |
| 2026-12-28 | DIA-187: bảng mục tiêu chất lượng hết `dự kiến:` — mục tiêu 3 ghi rõ đo k6 ngoài repo (p95 19 ms, 100 phòng, `61` exempt-001; không có test tự động trong repo), mục tiêu 6 → `test-prop-006`, mục tiêu 7 → `test-prop-008` + `test-e2e-013`; mục tiêu 8 đã là `test-perf-004` từ DIA-141 | diaryofagianna |
