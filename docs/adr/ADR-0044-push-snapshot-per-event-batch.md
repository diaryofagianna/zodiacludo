# ADR-0044 · đẩy snapshot sau mỗi batch event trận, client không tự dựng state

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-22 | diaryofagianna | — |

## bối cảnh

Rà soát v1.1 (mục 6.9) chỉ ra client chưa bao giờ áp `rolled`/`moved`/`turnstarted` vào `onlineGame`: `handleOnlineSnapshot` chỉ chạy khi có `snapshot`, và trước đây client chỉ xin snapshot một lần lúc `matchstarted`. Từ sau nước đi đầu tiên, bàn chơi online đứng yên dù event vẫn về đều: không thể chơi trọn một ván.

Hợp đồng v2 (docs/30) vốn đã có message `snapshot` và `ProtocolSnapshotPayload` đầy đủ; vấn đề là **nhịp phát**. Có hai cách lấp:

1. viết bộ áp event ở client (reducer từ `rolled`/`moved`/`turnended`/…);
2. để server đẩy snapshot theo batch event.

Bộ áp event sẽ phải dựng lại toàn bộ luật từ event: xúc xắc do server sinh từ seed đã cam kết (client không có seed khi ván đang diễn ra), thưởng lượt khi ra 6, bắt quân, xếp hạng/`turn_cap`, trạng thái `controllerEpoch`/bot takeover. Đó là bản sao thứ hai của `rules.ts`, dễ lệch với server và tạo cảm giác client tự quyết định state — trái nguyên tắc "room do là nguồn sự thật" (docs/32).

## quyết định

Server **đẩy một `snapshot` đầy đủ ở cuối mỗi batch event làm đổi trạng thái ván**, ngay sau các event trong cùng một outcome và trước khi trả về:

- `startmatch` (`matchstarted` + `turnstarted`), `roll`, `move`, `timeout`/lượt bot trong `processTimers`, `take_control`, `leave` khi đang chơi, và `seatstatechanged` lúc resume ghế đang mất kết nối;
- cả batch event **lobby** (`ready`, `updatesettings`, join, `leave` trong phòng chờ, `take_control`/resume đổi trạng thái ghế): `LobbyScreen` đọc `room.diceMode`, `room.turnTimerSeconds`, `room.startingSeatMode`, `room.seats[seat].ready` từ snapshot, nên nếu chỉ đẩy snapshot khi ván đã bắt đầu thì bấm đổi thiết lập/ready xong UI lobby đứng yên;
- một snapshot cho mỗi outcome (không phải mỗi event), `seq` bằng `seq` của event cuối batch; snapshot nằm trong cùng mảng broadcast nên được lưu vào dedupe và gửi lại y hệt khi client gửi trùng `cmdId`;
- client áp snapshot trong `onSnapshot` (đã có sẵn `handleOnlineSnapshot` → `setOnlineGame`); event chỉ còn để theo dõi `seq`, chat/reaction và `matchended`;
- client bỏ qua snapshot có `snapshot.seq` nhỏ hơn `lastReceivedSeq` (snapshot cũ phát lại không được kéo lùi state); snapshot batch có `seq` bằng mức đã áp không xoá bộ đếm retry của lệnh đang chờ, chỉ snapshot catch-up (`seq` lớn hơn) mới xoá;
- giữ một `requestsnapshot` khi nhận `matchstarted` như fallback tương thích ngược: worker cũ chỉ phát `matchstarted` vẫn chơi được, snapshot trùng `seq` là idempotent;
- không đổi hợp đồng v2, không thêm message mới, không bump `PROTOCOL_VERSION`.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| server đẩy snapshot theo batch event (chọn) | một nguồn sự thật, client không nhân bản luật, dùng lại message `snapshot` sẵn có, sửa được cả timeout/bot/take_control/leave | tốn băng thông: ~6,6 kB mỗi batch (state ván ~2,5 kB), 4 người ~26 kB/lượt |
| bộ áp event ở client | ít byte hơn, event đến là cập nhật | nhân bản rules engine (dice/seed ẩn, thưởng lượt, bắt quân, xếp hạng, bot), lệch state khó phát hiện, vi phạm thẩm quyền server |
| client replay command qua engine | tái dùng `apply()` | cần seed khi ván đang diễn ra, phá commit–reveal của docs/40; xúc xắc phải do server quyết định |
| snapshot mỗi event | state cập nhật sớm nhất | nhiều frame và byte hơn (mỗi event một snapshot), không cần thiết vì UI chỉ vẽ sau cả batch |
| snapshot theo hạn giờ (mỗi 1–2 s) | băng thông thấp | bàn chơi trễ, nước đi nhanh bị gộp/mất, phức tạp timer trên client |

## hệ quả

- Ván online chơi trọn được: mỗi `roll`/`move`/lượt bot đều kèm snapshot mới, `onlineGame` và `onlineMoves` trong `App.tsx` cập nhật theo.
- Chi phí: đo trên `RoomCore` với 1 người + 3 bot, snapshot ~6,6 kB; ván thường 100–200 lượt ≈ 0,7–1,4 MB/người, chạm trần 2000 lượt ≈ 13 MB/người. Chấp nhận ở v1.1; nếu đo tải thấy áp lực thì tối ưu bằng snapshot delta hoặc lược `chat` khỏi bản đẩy (cần ADR mới).
- `RoomCore` có `pushGameSnapshot()`; mọi nhánh làm đổi `gameState` hoặc trạng thái lobby gọi nó sau khi dựng xong broadcast và trước `storeDedupe`.
- `ZodiacNetClient` chống hồi quy `lastReceivedSeq` và phân biệt snapshot batch với snapshot catch-up; lệnh đang chờ chỉ được gỡ khi đúng loại event và (nếu event có `seat`/`changedBySeat`) đúng ghế của client — `leave` khi đang chơi khớp `seatstatechanged` của chính ghế đó.
- `docs/30` thêm `req-proto-015` (nhịp đẩy snapshot + client bỏ snapshot cũ), `docs/32` ghi nhịp phát; `test-proto-016` (server: `startmatch`/`roll`/`move`, kiểm cả batch timer ở `test-e2e-018`), `test-proto-017` (client: áp snapshot, bỏ snapshot cũ, giữ retry), `test-proto-018` (batch lobby), `test-proto-019` (nước đi ghế 1 với `pieceId`).
- Deploy: đây là thay đổi worker + client; worker nên deploy trước, nhưng fallback `matchstarted` giữ cho client mới chạy được với worker cũ khi rollback. Việc deploy migration `v2` + binding `RATE_SHARD` vẫn theo checklist docs/41 và ADR-0043.

liên kết: 30 §snapshot; 32 §phát sóng; 50 §test-proto-016/017; req-proto-015; adr-0003; adr-0025; adr-0043.
