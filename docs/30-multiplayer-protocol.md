# 30 · multiplayer protocol

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.1 | 11, 31 | adr-0003 | 2026-12-22 |

> mục đích: định nghĩa cách client và server trao đổi message qua websocket.
> ngoài phạm vi: command và event của miền game (xem 11), vòng đời phòng (xem 31), hạ tầng (xem 32).

yêu cầu miền `req-proto-*` phát biểu ở cuối tài liệu này.

## nguyên tắc

- một kết nối websocket cho **mỗi ghế** trong một ván.
- mọi thông điệp là json, có `type` và `v` (phiên bản schema).
- server là nguồn duy nhất phát sự kiện trận; client chỉ gửi ý định.
- mỗi sự kiện trận có `seq` tăng dần; thiếu `seq` thì client yêu cầu snapshot, **must not** bỏ qua.
- giá trị xúc xắc do server sinh từ rng có seed; seed ghi trong event log để kiểm chứng.
- mọi deadline (`turnstarted.deadline`, `seatstatechanged.seatholddeadlineat`) là giờ server.

## transport

| hạng mục | giá trị |
| --- | --- |
| giao thức | wss, text frame, json utf-8 |
| subprotocol | `zodiac-ludo.v2` |
| kích thước message | ≤ 4 kb; vượt → `message_too_large` |
| nén | `permessage-deflate` cho message > 512 b |
| kết nối/ghế | 1; kết nối mới cùng token đóng kết nối cũ (`session_replaced`) |
| ping | client gửi mỗi 20 s |
| chết | server coi là chết sau 45 s không có khung hợp lệ |

endpoint:

```
wss://<worker-host>/room/<roomCode>
```

resume token **must not** xuất hiện trong url, chat, log hay referral. token chỉ đi trong message `hello`. lý do: trình duyệt không cho đặt header tuỳ biến cho websocket, còn `sec-websocket-protocol` và query đều bị ghi vào log của proxy và cdn. vì vậy `ac-03` giữ nguyên, không có ngoại lệ query (q-009 đã đóng).

## mã phòng và định tuyến

- mã phòng: **6 ký tự**, bộ 32 ký tự `23456789abcdefghjklmnpqrstuvwxyz` (bỏ `0`, `o`, `1`, `i`). thuộc tính của mã ở 31.
- nhập không phân biệt hoa thường; server chuẩn hoá về chữ hoa.
- ánh xạ phòng → durable object bằng `idFromName(roomCode)`.
- **must not** dùng workers kv để tra mã phòng (kv chỉ nhất quán cuối cùng).
- một mã chỉ có một phòng:
  - `intent = create` trên mã đã tồn tại → `room_exists`;
  - `intent = join` trên mã chưa tồn tại → `room_not_found`.
- durable object **must not** ghi gì khi từ chối, để dò mã không tạo dữ liệu rác.
- dò mã bị giới hạn tốc độ theo 40.

## bắt tay (handshake)

### `hello` (client → server)

```
{
  "v": 2,
  "type": "hello",
  "roomCode": "K7M2QX",
  "intent": "create",          // create | join
  "resumeToken": null,         // có khi quay lại trận
  "guestId": "6f1c...",        // guest id cục bộ, nếu có
  "clientVersion": "1.0.3",
  "rulesVersion": "2.0.0"
}
```

### `welcome` (server → client)

```
{
  "v": 2,
  "type": "welcome",
  "matchId": "m_01j...",
  "seat": 2,
  "seq": 128,
  "resumeToken": "rt_...",     // chỉ trả khi tạo ghế mới
  "room": { "...": "roomState" },
  "snapshot": { "...": "snapshot" }  // nếu resume hoặc ván đã bắt đầu
}
```

### lỗi bắt tay

| mã | điều kiện | client xử lý |
| --- | --- | --- |
| `rules_version_mismatch` | `rulesVersion` khác server | hiện "phiên bản game đã thay đổi, vui lòng tải lại trang", không tự thử lại |
| `room_exists` | `intent = create` trên mã đã tồn tại | đổi mã hoặc chuyển sang `join` |
| `room_not_found` | `intent = join` trên mã chưa tồn tại | kiểm tra mã |
| `room_full` | phòng chờ đã đủ ghế | báo phòng đầy |
| `room_closed` | phòng đã đóng hoặc ván kết thúc và hết thời hạn khôi phục | dừng thử |
| `invalid_token` | resume token không hợp lệ hoặc đã bị thu hồi | dừng thử, mời vào phòng mới |

## client → server

| `type` | nội dung | ghi chú |
| --- | --- | --- |
| `hello` | `roomCode`, `intent`, `resumeToken` hoặc `guestId`, `clientVersion`, `rulesVersion` | mở đầu mọi kết nối |
| `roll` | `controllerEpoch` | chỉ hợp lệ khi đến lượt, chưa tung trong lần này, `controller = human` |
| `move` | `rollId`, `controllerEpoch`, `pieceId`, `die` (`1`, `2`, `"sum"`) | từ chối nếu `rollId` không phải phiên hiện hành hoặc nước đi không thuộc chuỗi cực đại |
| `take_control` | `controllerEpoch` | lấy lại quyền từ bot; từ chối nếu ghế đã `forfeited` |
| `ready` | `characterId`, `ready?: boolean` (mặc định `true`) | phòng chờ; `ready: false` huỷ sẵn sàng, giữ nguyên con giáp và đưa phòng về `waiting`; khi `true`, từ chối nếu ghế khác đã giữ con giáp đó (adr-0039), trừ `classic` |
| `setcharacter` | `seat`, `characterId` | phòng chờ; ghế mình, hoặc mọi ghế nếu là host; không đổi trạng thái sẵn sàng |
| `claimseat` | `seat` | phòng chờ; chuyển sang ghế trống (bot), ghế cũ trở lại bot, quyền host đi theo nếu là host |
| `startmatch` | — | chỉ host, chỉ khi mọi người thật đã sẵn sàng và mọi ghế đã được lấp |
| `updatesettings` | thiết lập phòng | chỉ host, chỉ trong phòng chờ |
| `leave` | — | rời trận chủ động, không hoàn tác |
| `chat` | `text` | ≤ 120 ký tự |
| `reaction` | `emoji` | từ bộ cố định |
| `report` | `seq` của tin nhắn chat | gửi vào hàng chờ |
| `requestsnapshot` | `fromSeq` | yêu cầu đồng bộ lại |
| `ping` | `t` | giữ kết nối |

ví dụ `move`:

```
{ "v": 2, "type": "move", "rollId": "r_01j8...", "controllerEpoch": 3, "pieceId": 9, "die": "sum" }
```

quy tắc:

- client **must not** gửi giá trị xúc xắc.
- `controllerEpoch` sai → `stale_controller_epoch`; state không đổi.
- `rollId` sai → `stale_roll`; state không đổi.
- không có lệnh bỏ một viên xúc xắc còn dùng được.
- bản đặc tả viết `takecontrol`; bộ tài liệu thống nhất `take_control` như 11 và quy ước định danh ở 00.

## server → client

| `type` | nội dung chính |
| --- | --- |
| `welcome` | `matchId`, `seat`, `seq`, trạng thái hoặc snapshot |
| `snapshot` | `seq`, toàn bộ trạng thái phòng, ván, ghế, phiên tung; server đẩy cuối mỗi batch event làm đổi trạng thái ván hoặc lobby (adr-0044) và trả khi `requestsnapshot` |
| `settingsupdated` | thiết lập phòng, người thay đổi |
| `playerjoined`, `playerleft` | `seat`, tên hiển thị, con giáp |
| `matchstarted` | `firstSeat`, danh sách ghế, `diceMode` |
| `turnstarted` | `seat`, `deadline`, `turnCount` |
| `rolled` | `seat`, `rollId`, `dice`, `rollIndex`, `bonusGranted`, `skipped` (tuỳ chọn: lượt bị bỏ vì không có nước) |
| `moved` | `seat`, `rollId`, `pieceId`, `from`, `to`, `captured`, `diceUsed`, `remainingDice`, `kind`/`toZone`/`finishes` (tuỳ chọn: để client phát đúng âm thanh) |
| `turnended` | `seat`, `nextSeat`, `reason` |
| `seatstatechanged` | bốn trường trạng thái, epoch, deadline (khối ở 31) |
| `hostchanged` | `seat` |
| `matchended` | lý do kết thúc, ghế hoàn thành đầu tiên, người thắng nếu có, và với từng ghế: số quân hoàn tất, tổng điểm tiến độ, hạng (hoặc null), có đồng hạng, bỏ cuộc, bị loại |
| `chat` | `seat`, `text`, `at`, `seq` |
| `reaction` | `seat`, `emoji` |
| `error` | `code`, `message`, `seq?` |
| `pong` | `t`, `serverTime` |

mọi event trận (từ `settingsupdated` đến `matchended`) **must** có `seq` liên tục. `chat` và `reaction` cũng nằm trong cùng dòng `seq` để báo cáo và replay đúng thứ tự.

kết quả ván chỉ đến từ `matchended`: không có client xem trận (01 §9) nên bảng hạng chỉ hiện cho ghế còn ngồi lúc server đóng ván, và hàng của ghế nào phải đúng hàng server đã gửi — hạng, đồng hạng, bỏ cuộc, bị loại — client không dựng lại hạng từ state cục bộ, trừ khi client chưa nhận được `matchended` (rớt đúng lúc đóng ván) thì bảng cục bộ là những gì còn hiển thị được (`req-proto-016`). phòng `finished` không có chuyển trạng thái nào quay lại `ready`/`playing`, nên màn hình kết quả online không có nút chơi lại.

## thứ tự, snapshot, resync

### `seq`

- bộ đếm duy nhất cho mỗi ván, bắt đầu từ 1.
- mỗi event tăng 1; `state.seq` = seq của event cuối.
- client theo dõi `lastSeq` = `seq` lớn nhất đã áp dụng thành công.

### phát hiện thiếu

```
if (event.seq !== lastReceivedSeq + 1) {
  // không áp dụng event
  send({ type: "requestsnapshot", fromSeq: lastReceivedSeq });
}
```

client **must not** áp dụng event ngoài thứ tự và **must not** tự bỏ qua.

### snapshot

`snapshot` chứa:

- `seq` mới nhất;
- toàn bộ trạng thái phòng (thiết lập, host, ghế);
- toàn bộ trạng thái ván (quân, lượt, `turnCount`, `diceMode`);
- trạng thái đầy đủ của từng ghế;
- `controllerEpoch` hiện tại;
- `seatholdDeadlineAt` nếu có;
- phiên tung và lượt hiện tại nếu trận đang dở;
- `rulesVersion`.

sau khi áp dụng, client đặt `lastReceivedSeq = snapshot.seq` và chỉ nhận event có `seq` lớn hơn.

### server đẩy snapshot theo batch event

client **must not** tự dựng lại bàn chơi hay trạng thái phòng từ event (adr-0044): xúc xắc, seed, thưởng lượt, bắt quân và bot takeover chỉ server quyết định. vì vậy sau mỗi batch event làm đổi trạng thái ván hoặc lobby, server **must** gửi thêm một message `snapshot` ở cuối batch:

- event trận: `startmatch`, `roll`, `move`, `timeout`/lượt bot, `take_control`, `leave` khi đang chơi, resume ghế mất kết nối;
- event lobby: `ready`, `updatesettings`, `hello` join (player mới vào), `leave` trong phòng chờ, `take_control`/resume đổi trạng thái ghế — nhờ vậy `room.diceMode`, `room.turnTimerSeconds`, `room.startingSeatMode`, `room.seats[seat].ready` và chủ phòng trong UI cập nhật ngay;
- đúng một snapshot cho mỗi outcome, sau các event của batch, `seq` = `seq` của event cuối;
- snapshot nằm trong cùng phản hồi dedupe của `cmdId`;
- client áp snapshot mới nhất; snapshot có `snapshot.seq` nhỏ hơn `lastReceivedSeq` bị bỏ qua;
- snapshot batch trùng `seq` đã áp không xoá retry của lệnh đang chờ; snapshot catch-up (`seq` lớn hơn) thì xoá;
- worker cũ không đẩy snapshot vẫn tương thích: client xin snapshot một lần khi nhận `matchstarted`.

`chat`/`reaction` không kèm snapshot (chỉ là thông báo, không đổi trạng thái phòng cần dựng lại).

### khi nào yêu cầu snapshot

| sự kiện | hành động |
| --- | --- |
| `seq` không liên tục | `requestsnapshot` |
| reconnect | `hello` với `resumeToken` → `snapshot` |
| `stale_controller_epoch` hoặc `stale_roll` | `requestsnapshot`, không tự gửi lại nước đi |
| tab ẩn > 60 s | `requestsnapshot` khi quay lại |
| snapshot không khớp state dựng từ event | `requestsnapshot` một lần, nếu vẫn lệch thì báo lỗi |
| `matchstarted` trên worker cũ không đẩy snapshot | `requestsnapshot` một lần (fallback tương thích) |

## idempotency

`seq` bảo vệ thứ tự nhưng không bảo vệ việc gửi trùng khi mạng chập chờn: client gửi `move`, không nhận phản hồi, gửi lại, và server áp dụng hai lần. vì vậy mỗi command mang một khóa:

- client sinh `cmdId` (uuid v7) cho mỗi command và **giữ nguyên** khi gửi lại.
- server lưu `cmdId → phản hồi` cho **256 command gần nhất** của mỗi ván.
- nhận `cmdId` đã có: **must** trả lại phản hồi cũ (cùng `seq`), **must not** áp dụng lại.
- cửa sổ dedupe hết hạn sau 10 phút hoặc 256 command, tùy điều kiện nào đến trước.

client chỉ gửi lại khi chưa nhận phản hồi cho `cmdId` đó, tối đa 3 lần, rồi xin snapshot thay vì đoán. lệnh đang chờ chỉ được gỡ khi event xác nhận đúng loại **và** (nếu event mang `seat`/`changedBySeat`) đúng ghế của client (`setcharacter` được xác nhận bởi `playerjoined` của ghế được đổi); `leave` khi đang chơi được xác nhận bởi `seatstatechanged` của chính ghế đó (không có `playerleft`).

lệnh phát sinh khi kết nối đang `connecting`/`reconnecting`/`disconnected` hoặc trước `welcome` được client xếp hàng (không gửi trên socket đóng) và gửi sau `welcome` với đúng `cmdId`; lệnh đã rời socket cũ mà chưa được xác nhận cũng được phát lại trong cùng lượt flush và tốn một lần trong 3 lần thử. lệnh xếp hàng chưa từng rời client thì không tốn lượt thử; `disconnect()` hoặc lỗi kết thúc (`invalid_token`, `room_closed`...) xoá hàng đợi và từ chối lệnh mới.

## reconnect và resume

### trình tự

```
note: mất mạng
server: 45 s không khung → humanstatus = disconnected
server: seatholdDeadlineAt = now + 60 s
server --> client: seatstatechanged (nếu còn kết nối)
client -> server: wss + hello { resumeToken }
alt token hợp lệ
    server --> client: welcome + snapshot
else token sai hoặc hết hạn
    server --> client: error invalid_token
end
```

### quy tắc

- resume thành công **không** tự chuyển `controller` từ bot về human.
- từ risk-016 (2026-12-23), browser client giữ resume token trong cookie HttpOnly `zl_resume`; server đọc cookie ở lúc upgrade. Trường `hello.resumeToken` vẫn được chấp nhận cho client cũ và test.
- nếu `controller = bot` và `humanStatus != forfeited`, client hiện nút "lấy lại quyền điều khiển" và gửi `take_control`.
- một resume token chỉ có một kết nối hoạt động; kết nối mới đóng kết nối cũ với `session_replaced`.
- resume token hiệu lực đến khi ván kết thúc, trừ khi người chơi `leave`.
- client **must not** tự suy ra ghế đã chuyển bot từ thời gian cục bộ; chỉ dùng `seatstatechanged` hoặc `snapshot`.

### backoff

khi websocket bị đóng hoặc không nhận được phản hồi, client đặt trạng thái `reconnecting` và thử lại theo:

```
1 s, 2 s, 4 s, 8 s, 15 s, sau đó 15 s + jitter ±20%
```

- tiếp tục thử khi: token còn hiệu lực, người dùng chưa chọn rời, chưa nhận `room_closed` hoặc `invalid_token`.
- sau **60 giây** liên tục thất bại: ui chuyển `disconnected`, dừng hẹn giờ tự thử; thử lại khi có sự kiện `online`/`visibilitychange` hoặc người dùng bấm "vào lại trận".

### trạng thái kết nối

| trạng thái | ý nghĩa |
| --- | --- |
| `connecting` | đang mở kết nối lần đầu |
| `connected` | đang nhận trạng thái trận |
| `reconnecting` | kết nối gián đoạn, đang tự thử lại |
| `disconnected` | không còn tự thử theo hẹn giờ; chờ người dùng hoặc sự kiện mạng |

`disconnected` **chỉ** nói về kết nối client, không nói gì về ghế.

## đồng hồ và giữ kết nối

- client gửi `ping` mỗi 20 s; server trả `pong`.
- server đóng kết nối nếu không nhận được frame nào trong **45 s** (code `1001`).
- `turnstarted.deadline` là thời điểm tuyệt đối; client hiển thị theo đồng hồ server.
- `pong` chứa `serverTime`; client tính offset:

```
offset = serverTime - clientNow        // làm mượt bằng ewma, α = 0.2
remaining = deadlineAt - (clientNow + offset)
```

- client **must not** tự kết thúc lượt khi đồng hồ về 0; chỉ server quyết định timeout.
- deadline giữ chỗ chỉ lấy từ `seatstatechanged` hoặc `snapshot`.

## replay

- chỉ ván online có replay.
- khi ván kết thúc, event log được chép sang d1, giữ **30 ngày** (retention ở 33).
- endpoint: `GET /api/matches/{matchId}/replay` trả danh sách event đã xác thực, không có resume token; xác thực người trong ván bằng header `Authorization: Bearer <resumeToken>` so với `match_players.participant_token_hash` (không đưa token vào url, `q-009`/`req-sec-011`), bật cờ cũng không mở quyền cho người ngoài ván.
- client dựng lại bằng cùng `@zodiac/rules`, không dùng video.
- replay **must** cho cùng `reason`, `humanwinnerseat`, `rank`, `tiedrank`, `progressPoints` với kết quả trực tiếp.
- *phân bổ release (2026-12-22, [adr-0042](adr/ADR-0042-replay-online-deferred-to-v1.2.md)):* v1.1 chỉ chép event sang D1; endpoint vẫn trả `403 replay_forbidden` vì chưa có xác thực "người trong ván". Từ v1.2.0 (2026-12-22), việc truy xuất đã bật: cờ `PUBLIC_REPLAY_ENABLED = "true"`, client fetch + dựng lại `ReplayEvent[]` (`src/game/onlineReplay.ts`) và `test-e2e-013` khớp `matchended`; endpoint vẫn fail-closed, chỉ người trong ván có `Authorization: Bearer <resumeToken>` khớp `participant_token_hash` mới xem được, người ngoài nhận `403 replay_forbidden` (`risk-012`, `test-sec-016`). Ván archive trước migration `0002` có hash `NULL` nên không xem lại được.

## phiên bản và tương thích

| thay đổi | yêu cầu |
| --- | --- |
| thêm field | tăng minor, giữ `v`; client cũ bỏ qua field lạ |
| thêm `type` | tăng minor; client cũ nhận `unsupported_type` và bỏ qua |
| đổi ngữ nghĩa field | **must** tăng `v` |
| đổi luật | **must** tăng `rulesVersion`; client cũ bị từ chối |
| bỏ field | **must** tăng `v` |

server **must** từ chối `v` không hỗ trợ và trả `supported: [2]`.

## mã lỗi

| mã | nhóm | client xử lý |
| --- | --- | --- |
| `rules_version_mismatch` | bắt tay | tải lại trang |
| `room_exists` | bắt tay | đổi mã |
| `room_not_found` | bắt tay | kiểm tra mã |
| `room_full` | bắt tay | báo đầy |
| `character_taken` | phòng chờ | chọn con giáp khác |
| `room_closed` | bắt tay, reconnect | dừng, về trang chủ |
| `invalid_token` | bắt tay, reconnect | dừng, vào phòng mới |
| `session_replaced` | kết nối | không gửi lệnh nữa |
| `match_finished` | reconnect | hiện kết quả |
| `stale_controller_epoch` | lệnh | snapshot; không tự gửi lại |
| `character_taken` | phòng chờ | chọn con giáp khác; danh sách trống lấy từ `welcome` |
| `stale_roll` | lệnh | snapshot |
| `not_your_turn` | lệnh | bỏ qua |
| `illegal_move` | lệnh | bỏ highlight, snapshot nếu lặp |
| `rate_limited` | lệnh | backoff theo `retryAfter` |
| `message_too_large` | transport | không gửi lại |
| `unsupported_type` | transport | không gửi lại |
| `internal_error` | server | backoff, báo cáo |

`message` **must not** chứa stack trace, id nội bộ hay dữ liệu cá nhân.

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-proto-001 | json có `type` và `v`, field lạ bị bỏ qua | test-proto-001 |
| req-proto-002 | `hello`/`welcome` đúng schema, cấp resume token khi tạo ghế mới | test-proto-002 |
| req-proto-003 | `rulesVersion` lệch bị từ chối | test-proto-003 |
| req-proto-004 | `create`/`join` trả đúng `room_exists`/`room_not_found` | test-proto-004 |
| req-proto-005 | thiếu `seq` → yêu cầu snapshot, không bỏ qua | test-proto-007 |
| req-proto-006 | snapshot chứa đủ trường theo mục snapshot | test-proto-008 |
| req-proto-007 | reconnect bằng token nhận snapshot khớp state server | test-proto-006 |
| req-proto-008 | lệnh mang `controllerEpoch` cũ bị từ chối | test-proto-005 |
| req-proto-009 | `rollId` cũ bị từ chối | test-proto-009 |
| req-proto-010 | chat ≤ 120 ký tự, giới hạn 5 tin/10 s | test-sec-006 |
| req-proto-011 | bảng mã lỗi đầy đủ, không lộ dữ liệu cá nhân | test-proto-010 |
| req-proto-012 | một kết nối mỗi ghế; token mới đóng kết nối cũ | test-proto-011 |
| req-proto-013 | gửi lại cùng `cmdId` không áp dụng hai lần | test-proto-012 |
| req-proto-015 | server đẩy snapshot cuối mỗi batch event trận/lobby; client áp snapshot, bỏ snapshot cũ; `move` gửi `pieceId = seat*4+horseId` | test-proto-016, test-proto-017, test-proto-018, test-proto-019 |
| req-proto-016 | bảng hạng khi ván online kết thúc vẽ từ `matchended.standings` (hạng, đồng hạng, bỏ cuộc, bot bị loại), không suy lại từ state cục bộ trừ khi client chưa nhận được khung đó; phòng `finished` không có lệnh quay lại ván nên không có nút chơi lại | test-e2e-031 |

### phần bản cũ không dùng

bản cũ của tài liệu này là một thế hệ giao thức khác (v1, ticket). những điểm đã bị thay thế:

| bản cũ | bản hiện tại | lý do |
| --- | --- | --- |
| subprotocol `zodiac-ludo.v1`, `v: 1` | `zodiac-ludo.v2`, `v: 2` | bản mới |
| ticket JWT dùng một lần, ttl 60 s | resume token cấp cho ghế | 01 §6.1: quyền sở hữu ghế do resume token; ticket có thể quay lại khi có tài khoản (v1.2) |
| envelope `{ type: cmd/ack/evt/snap/err }` | message phẳng `{ v, type, ... }` | bản mới; một cấp `type` thay vì hai |
| ring buffer 256 event để replay | luôn trả `snapshot` khi resume | bản mới; đơn giản hơn, chậm hơn không đáng kể với ván ≤ 2000 lượt |
| `baseseq` để phát hiện lệch | `lastReceivedSeq` + `requestsnapshot` | cùng mục đích, một cơ chế |
| heartbeat 15 s | ping 20 s, chết sau 45 s | thống nhất với 31 |
| spectator, `featureflags` | không có | 01 §9 không có người xem |
| `err_` tiền tố mã lỗi | mã không tiền tố | quy ước định danh ở 00 |
| `req-proto-002..014` (bản cũ) | `req-proto-001..013` | đánh số lại; ý còn giá trị đã nằm trong bảng mới |

`cmdid` của bản cũ **được giữ**, đổi tên thành `cmdId`, vì khung tài liệu yêu cầu khóa idempotency và bản mới không có cơ chế nào thay thế.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | viết theo bản giao thức v2: transport, hello/welcome, 13 message client, 16 message server, seq/snapshot/resync, reconnect và backoff, đồng hồ, replay, phiên bản, bảng mã lỗi, 13 yêu cầu | openhands |
| 2026-12-20 | thêm `cmdId` (lấy từ bản v1) để đáp ứng yêu cầu khóa idempotency; ghi bảng phần bản cũ bị thay thế | openhands |
| 2026-12-20 | bỏ fallback query cho resume token; token chỉ đi trong `hello`, đóng q-009 | openhands |
| 2026-12-20 | `ready` mang `characterId`; thêm mã lỗi `character_taken` theo adr-0039 | openhands |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | adr-0044: server đẩy snapshot cuối mỗi batch event trận; client không tự dựng state từ event, bỏ snapshot cũ; thêm `req-proto-015` | diaryofagianna |
| 2026-12-22 | sau review: mở rộng snapshot sang batch event lobby (`ready`/`updatesettings`/join/leave); ghi rõ lệnh chờ chỉ gỡ theo loại event + đúng ghế; `move` dùng `pieceId` | diaryofagianna |
| 2026-12-22 | ghi rõ replay xác thực qua `Authorization` + `participant_token_hash` (migration `0002`), fail-closed kể cả khi bật cờ | diaryofagianna |
| 2026-12-22 | cập nhật trạng thái v1.2.0: cờ `PUBLIC_REPLAY_ENABLED = "true"`, client fetch/dựng replay và `test-e2e-013` đã bật; endpoint vẫn chỉ cho người trong ván | diaryofagianna |
| 2026-12-22 | thêm skipped cho `rolled` và kind/toZone/finishes cho `moved` để client online phát đủ âm thanh của ván (hop, deploy, kick, finishSlot, noMoves) như ván local | diaryofagianna |
| 2026-12-23 | browser client giữ resume token trong cookie HttpOnly `zl_resume` (server đọc ở upgrade); `hello.resumeToken` vẫn hợp lệ cho client cũ/test | diaryofagianna |
| 2026-12-23 | thêm `setcharacter` và `claimseat` cho lobby: đổi linh vật ghế mình (host đổi mọi ghế) và chuyển sang ghế trống | diaryofagianna |
| 2026-12-24 | thêm `req-proto-016`: màn kết quả online vẽ theo `matchended.standings` (hạng/đồng hạng/bỏ cuộc/bị loại), không có chơi lại vì phòng `finished` không quay lại ván; ghi rõ các trường hạng của `matchended` | diaryofagianna |
| 2026-12-25 | bảng yêu cầu giao thức không phải sửa ô nào (mọi id đều có test thật), nhưng từ đợt này nó nằm trong phạm vi `check:trace:audit` vì cổng đọc toàn bộ markdown của repo thay vì danh sách ba tài liệu tay giữ | diaryofagianna |
| 2026-12-26 | DIA-184: `ready` nhận thêm `ready?: boolean` (mặc định `true` để tương thích client v2 cũ), cho phép huỷ sẵn sàng hai chiều; huỷ không đổi con giáp và không bị chặn bởi `character_taken` | diaryofagianna |
