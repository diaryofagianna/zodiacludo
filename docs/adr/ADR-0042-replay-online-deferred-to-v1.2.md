# ADR-0042 · dời replay online sang v1.2; v1.1 chỉ giữ cơ chế lưu event ở D1

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-22 | diaryofagianna | [adr-0026](ADR-0026-replay-30-days-d1.md) (phần tiếp cận replay v1.1) |

## bối cảnh

`01` §9 xếp replay online (`ac-27`) vào v1.1; `adr-0026` chốt chép event sang `match_events` trong D1, giữ 30 ngày. Cơ chế archive đã chạy thật trên production (`matches`, `match_players`, `match_events` được ghi khi `matchended`, cron sweep 03:00 UTC), nhưng ba điều kiện để **người chơi xem lại** chưa có ở v1.1:

1. `wrangler.toml` giữ `PUBLIC_REPLAY_ENABLED = "false"`. Worker trả `403 replay_forbidden` cho **mọi** caller, thay vì "chỉ người trong ván" như `30` §replay, `32` §replay và biện pháp giảm nhẹ `risk-012` ở `40` quy định. Đây là khoảng trống xác thực, không phải một cờ tắt đơn thuần.
2. Để kiểm quyền đúng thì phải biết ghế nào thuộc ván nào. `match_players` hiện **không** lưu hash của resume token; DO chỉ lưu `resume_hash` trong state riêng.Muốn xác thực qua HTTP mà không đưa token vào URL (`ac-03`, `q-009`, `req-sec-011`) thì cần migration thêm cột + header `Authorization` + luồng cấp/thu hồi token — đổi hợp đồng v2 đã đóng băng.
3. Client chỉ có replay của ván **local** (`MatchRecord.commandLog` → `rebuildReplayFromCommandLog`). Chưa có đường fetch `GET /api/matches/{id}/replay`, chưa có chuyển event log sang `ReplayEvent[]`, và `test-e2e-013` chưa tồn tại trong mã nguồn.

Làm đủ ba việc này tại thời điểm đóng release v1.1 là mở rộng phạm vi muộn, rủi ro cho một endpoint chưa có người dùng nào.

## quyết định

Giữ nguyên cơ chế **lưu** replay đã deploy (`match_events` 30 ngày, `matches.replay_expires_at`, cron xoá), nhưng **dời việc phơi bày endpoint/UI và `ac-27` sang v1.2**:

- Trong v1.1 `PUBLIC_REPLAY_ENABLED` giữ `false`; `GET /api/matches/:id/replay` trả `403 replay_forbidden`. Không có replay người dùng cuối ở v1.1.
- `ac-27` và `test-e2e-013` được gắn nhãn **v1.2** trong `01` và `50`; không nằm trong cổng chặn release v1.1.
- `adr-0026` vẫn có hiệu lực với phần archive/retention; phần "replay truy xuất được trong v1.1" bị thay thế bởi ADR này.
- Trước khi bật replay ở v1.2 phải làm đủ: (a) xác thực người trong ván qua hash token hoặc cơ chế tương đương, không đưa token vào URL — **đã làm ở tầng worker 2026-12-22**: migration `0002` thêm `match_players.participant_token_hash` (archive ghi `hashResumeToken` của ghế), `GET /api/matches/:id/replay` kiểm `Authorization: Bearer <resumeToken>` và trả `403 replay_forbidden` cho mọi caller không phải người trong ván **kể cả khi `PUBLIC_REPLAY_ENABLED=true`** (`test-sec-016`); ván archive trước `0002` có cột `NULL` nên không xem lại được; (b) **đã làm 2026-12-22**: client `fetchOnlineReplay` + `buildOnlineReplay` (`src/game/onlineReplay.ts`) dựng `ReplayEvent[]` bằng cùng `rulesVersion` và seed lộ ở `matchended`; (c) **đã làm**: `test-e2e-013` trong `tests/v12.test.mjs` kiểm `reason`, `humanwinnerseat`, `rankingeligible`, `placement`, `progresspoints` khớp `matchended`; (d) **đã làm**: SLO "replay có sẵn trong 24 giờ" và cảnh báo P1 tương ứng ở `docs/41`. Cờ đã bật sau khi các gate v1.2 xanh.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| Bật cờ `PUBLIC_REPLAY_ENABLED=true` ngay | không đổi code, replay truy cập được | public tên/guest id của người trong ván, vi phạm `risk-012`; không đúng "chỉ người trong ván" của `30`/`32` |
| Làm xác thực người trong ván trong v1.1 | đúng `ac-27` ngay trong release | cần migration mới, đổi hợp đồng v2, nối client và viết E2E trong lúc đang chốt release; rủi ro cao hơn giá trị một tính năng chưa có người dùng |
| Dời sang v1.2 (chọn) | giữ dữ liệu đã archive, không mở lỗ hổng quyền, cổng release không bị chặn | `ac-27` không hoàn thành ở v1.1; phải ghi rõ trong docs/release note để không hiểu nhầm |

## hệ quả

- `ac-27` chuyển từ v1.1 sang v1.2; `test-e2e-013` là test v1.2, không phải nợ test của v1.1.
- Cờ `PUBLIC_REPLAY_ENABLED` là biến Worker, mặc định `false` trong mã (chỉ bật khi giá trị đúng bằng `"true"`); `wrangler.toml` đặt `"true"` sau khi các gate v1.2 xanh (2026-12-22), nên v1.2 mở replay cho người trong ván. `docs/41` ghi trạng thái theo ADR-0042.
- `docs/30`, `docs/32`, `docs/33`, `docs/40`, `docs/41`, `docs/50`, `docs/61` được cập nhật để phân biệt rõ: **archive v1.1** / **truy xuất v1.2**.
- Dữ liệu replay vẫn là dữ liệu cá nhân (tên/guest id trong event log); chính sách dữ liệu ở `docs/privacy-policy.md` nêu rõ thời gian giữ 30 ngày và cơ chế xoá, dù chưa có giao diện xem lại.

liên kết: 01 §9; 30 §replay; 32 §replay; 33 §archive và replay; 40 risk-012; 41 checklist; req-eng-006; req-be-004; ac-27; test-e2e-013; adr-0026.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-139: chuẩn hoá cột `thay thế` ở bảng đầu file theo chiều ADR mới → ADR bị thay thế (xem quy tắc `60`); trạng thái vòng đời không đổi | diaryofagianna |
