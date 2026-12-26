# 31 · room & session lifecycle

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.1 | 10, 11 | — | 2026-12-21 |

> mục đích: mô tả phòng từ lúc tạo đến lúc hết hạn, và cách xử lý người chơi rớt mạng.
> ngoài phạm vi: định dạng message (xem 30), hạ tầng lưu trữ (xem 32).

yêu cầu miền `req-seat-*` (ví dụ `req-seat-002` cho `controllerepoch`, `req-seat-004` cho mất kết nối, `req-seat-007` cho `take_control`) phát biểu ở tài liệu này.

## máy trạng thái của phòng

| trạng thái phòng | sự kiện | điều kiện | trạng thái kế |
| --- | --- | --- | --- |
| waiting | `join` | phòng còn ghế trống | waiting |
| waiting | `ready` | mọi ghế đã có người thật hoặc bot, ít nhất một người thật sẵn sàng | ready |
| ready | `start` | chủ phòng bấm bắt đầu và **mọi** người thật đã sẵn sàng | playing |
| ready | người thật rời | còn người ở lại | waiting |
| playing | ván kết thúc | có `matchended` theo 10 | finished |
| waiting, ready | hết 10 phút | ván chưa bắt đầu | expired |
| finished | hết thời gian lưu | — | expired |

- không tồn tại ghế trống trong ván đang chơi: ghế chưa có người thật phải được lấp bằng `native-bot` trước khi bắt đầu.
- chủ phòng chỉ xoá phòng khi ván chưa bắt đầu; trong ván chỉ có thể rời như người khác.
- mọi người rời phòng chờ → phòng đóng ngay, không chờ hết 10 phút.

sơ đồ nguồn: [`diagrams/room-state-machine.puml`](diagrams/room-state-machine.puml). message ở 30 phải bám đúng các trạng thái và phép chuyển này.

## mã phòng

| thuộc tính | quy tắc |
| --- | --- |
| độ dài và ký tự | 6 ký tự, bộ 32 ký tự không dễ nhầm (bỏ `0`, `o`, `1`, `i`) |
| thời hạn hiệu lực | phòng chờ sống tối đa 10 phút kể từ lúc tạo nếu ván chưa bắt đầu |
| chống đoán mã | 32⁶ ≈ 1,07 tỉ tổ hợp; giới hạn số lần thử theo guest id ở 40 |
| chia sẻ | mã 6 ký tự hoặc liên kết mời; liên kết chứa mã, không chứa resume token |

định tuyến (ánh xạ mã → durable object, chuẩn hoá chữ hoa, ngữ nghĩa `create`/`join`, cấm dùng workers kv) ở 30. tài liệu này chỉ giữ thuộc tính của mã.

## join, ready, start

| bước | ai thực hiện | điều kiện | kết quả |
| --- | --- | --- | --- |
| tạo phòng | người chơi bất kỳ, kể cả guest | chưa ở trong phòng khác | phòng `waiting`, người tạo là host, server cấp mã 6 ký tự |
| vào phòng | người có mã hoặc liên kết | phòng `waiting` hoặc `ready`, còn ghế | nhận ghế, nhận **resume token**, xem thiết lập trước khi sẵn sàng |
| sẵn sàng / huỷ sẵn sàng | từng người thật | đã vào phòng | gửi `ready` kèm `characterId` và `ready?: boolean` (mặc định `true`); `ready: false` giữ nguyên con giáp, đưa phòng về `waiting` và chặn `startmatch`; khi `true`, do từ chối trùng con giáp (adr-0039); phòng sang `ready` khi mọi ghế đã có người thật hoặc bot |
| bắt đầu | host | `ready` và mọi người thật đã sẵn sàng; ghế bot không cần sẵn sàng | `playing`, phát `matchended` khi kết thúc |

gán ghế mặc định theo thứ tự tham gia; host được đổi. số người chơi, mức bot từng ghế, số xúc xắc, thời gian mỗi lượt và người đi trước do host chọn (01 §5.1).

## hạn lượt

| giai đoạn | thời hạn | khi hết hạn |
| --- | --- | --- |
| cả lượt gốc (từ lúc đến lượt đến khi kết thúc, gồm mọi lần tung và lượt thưởng) | 20/30/60 giây, mặc định 30; chỉ chế độ online | server tự tung nếu chưa tung rồi tự đi bằng `casual` đến hết lượt, kể cả lượt thưởng; bộ đếm hết giờ +1 |

- đồng hồ chạy theo lượt, không theo từng thao tác: người chơi dùng bao nhiêu thời gian cho việc tung hay chọn quân là quyền của họ trong hạn lượt.
- chế độ bot và tại chỗ **must not** có đồng hồ lượt (01 §4).
- hết giờ 3 lượt liên tiếp → `controller = bot`, `botreason = timeout`.
- lượt do bot chơi không tăng bộ đếm hết giờ của người thật; người chơi gửi `roll` hoặc `move` hợp lệ thì bộ đếm về 0.
- đồng hồ là giờ server; client chỉ hiển thị và **must not** tự đếm deadline.

## rớt mạng và giữ chỗ

| tình huống | thời gian | hành vi |
| --- | --- | --- |
| không nhận được khung hợp lệ nào | 45 giây kể từ `lastservercontactat` | `humanstatus = disconnected`, giữ `controller = human`, tăng `disconnectepoch`, đặt `seatholddeadlineat = detectedat + 60 000`, phát `seatstatechanged` |
| đang trong thời gian giữ chỗ | 60 giây | đồng hồ lượt vẫn chạy; người chơi resume được và tiếp tục với epoch hiện tại |
| hết 60 giây không resume hợp lệ | — | `controller = bot`, `botreason = disconnect`, tăng `controllerepoch`, `seatholddeadlineat = null` |
| quay lại khi đang do bot điều khiển | — | phải gửi `take_control`; resume **không** tự trả quyền |
| rời trận chủ động | — | `humanstatus = forfeited`, `controller = bot`, `botreason = forfeited`, thu hồi resume token, không hoàn tác |

tổng thời gian tối đa từ khung cuối cùng server nhận đến khi bot tiếp quản là **105 giây**: 45 giây phát hiện + 60 giây giữ chỗ.

deadline hợp lệ duy nhất là `seatholddeadlineat` do server phát trong `seatstatechanged` hoặc `snapshot`; client **must not** tự cộng 60 giây vào thời điểm phát hiện mất mạng.

trạng thái ghế phát đi là trạng thái **đầy đủ**, không chỉ phần thay đổi:

```
type seatstatechanged = {
  type: "seatstatechanged";
  seq: number;
  seat: number;
  seattype: "human" | "native-bot";
  controller: "human" | "bot";
  humanstatus?: "connected" | "disconnected" | "forfeited";
  botreason?: "configured" | "timeout" | "disconnect" | "forfeited";
  controllerepoch: number;
  disconnectepoch: number;
  effectiveat: number;
  seatholddeadlineat: number | null;
};
```

`effectiveat` và `seatholddeadlineat` dùng unix milliseconds theo đồng hồ server.

rời trận chủ động **must** có hộp thoại xác nhận nêu rõ: ghế xếp hạng cuối, bot tiếp quản vĩnh viễn, không thể quay lại.

## bot thay thế

hành vi bot theo 12; phần chọn mức khó và trả quyền thuộc tài liệu này.

- bot tiếp quản do hết giờ, mất kết nối hoặc rời trận luôn dùng `casual`, bất kể mức chủ phòng đặt cho ghế.
- `take_control` hợp lệ: kiểm resume token, kiểm `humanstatus != forfeited`, bot hoàn tất phần bắt buộc của lượt đang dở, rồi `controller = human` từ lần tung kế tiếp, tăng `controllerepoch`, `humanstatus = connected`, phát `seatstatechanged`.
- `controllerepoch` tăng mỗi lần `controller` đổi; mọi lệnh mang epoch cũ bị từ chối với `stale_controller_epoch`.
- `native-bot` không bao giờ làm host và không có `humanstatus`.
- host rời → quyền host chuyển cho người thật kế tiếp theo thứ tự tham gia.

## kết thúc và hết hạn

| điều kiện | hành động | dữ liệu giữ lại |
| --- | --- | --- |
| ván kết thúc (`human_finished`, `turn_cap`, `remaining_human_wins`) | phát `matchended`, phòng sang `finished` | `matchended`, event log cho replay (v1.1) |
| mọi ghế người thật `forfeited` (`no_human_remaining`) | phát `matchended`, đóng phòng sau thời hạn khôi phục | `matchended` để lưu lịch sử |
| phòng chờ hết 10 phút | xoá phòng, báo cho người trong phòng | không |
| mọi người rời phòng chờ | đóng ngay | không |

`finished` là trạng thái chặn: không có lệnh nào đưa phòng về `ready` hay `playing` (muốn chơi tiếp phải tạo phòng mới), nên client chỉ hiển thị bảng kết quả rồi rời về trang chủ. Bảng đó vẽ từ `standings` của `matchended` theo `req-proto-016`. Vì vậy nút chơi lại/chơi tiếp/ván mới không xuất hiện ở ván online, kể cả với chủ phòng.

Rời trận giữa ván là con đường duy nhất để thoát: gửi `leave`, ghế nhận `forfeited` (req-seat-006), token resume bị thu hồi. Nếu đó là người thật cuối cùng thì ván kết thúc vì `no_human_remaining`; nếu còn đúng một người thật thì ván kết thúc vì `remaining_human_wins` cho người ở lại — hai nhánh này là đường ngắn nhất để kiểm thử màn kết quả online (`test-e2e-031`). Menu tạm trong ván online phải nối vào đúng luồng `leave` đó, không được ẩn nút chơi lại của ván tại chỗ.

## giới hạn

| giới hạn | giá trị | lý do |
| --- | --- | --- |
| số người mỗi phòng | 4 | luật 10: 2–4 ghế |
| số phòng mỗi người | 5 phòng mỗi 10 phút, 20 phòng mỗi ngày | rate limit theo ip hoặc guest id (40) |
| thời gian sống phòng chờ | 10 phút | 01 §5.1 |
| thời gian lưu phòng đã kết thúc | 10 phút | giữ để client lấy kết quả và replay, sau đó do bị xoá (32) |

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-seat-001 | bốn trường trạng thái ghế tách biệt: `seattype`, `controller`, `humanstatus`, `botreason` | (chưa cấp) |
| req-seat-002 | `controllerepoch` tăng mỗi lần `controller` đổi; lệnh mang giá trị cũ bị từ chối | test-proto-005 |
| req-seat-003 | `native-bot` không bao giờ là host, không có `humanstatus` | test-unit-054 |
| req-seat-004 | 45 giây không khung hợp lệ → `humanstatus = disconnected`; 60 giây giữ chỗ không resume → `controller = bot`, `botreason = disconnect` | test-e2e-008 |
| req-seat-005 | deadline do server phát; client không tự đếm | test-proto-014 |
| req-seat-006 | rời trận → `forfeited`, thu hồi resume token, không hoàn tác | (chưa cấp) |
| req-seat-007 | `take_control` trả quyền từ lần tung kế tiếp, sau khi bot hoàn tất lượt | test-e2e-009 |
| req-seat-008 | hết giờ 3 lượt liên tiếp → `controller = bot`, `botreason = timeout` | test-unit-048 |
| req-seat-009 | host rời → chuyển cho người thật kế tiếp theo thứ tự tham gia | (chưa cấp) |
| req-seat-010 | một con giáp chỉ thuộc một ghế trong ván; `ready` trùng trả `character_taken`; `classic` không bị khoá (adr-0039) | test-proto-015 |
| req-seat-011 | `finished` chặn: không lệnh nào đưa phòng về `ready`/`playing`; client online không có nút chơi lại và thoát bằng `leave` → `forfeited` | test-e2e-031 |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | điền vòng đời phòng, mã phòng, join/ready/start, đồng hồ lượt, giữ chỗ 45+60 giây, `take_control`, chín yêu cầu `req-seat-*` | openhands |
| 2026-12-20 | `ready` kèm `characterId`; ghế giữ con giáp duy nhất trong ván | openhands |
| 2026-12-20 | trỏ phần định tuyến mã phòng về 30; tách `test-proto-014` cho `req-seat-005` | openhands |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-24 | ghi rõ `finished` chặn chơi lại, bảng kết quả online vẽ theo `matchended.standings`, luồng thoát giữa ván đi qua `leave` → `forfeited` (điều khiển `remaining_human_wins`); thêm `req-seat-011` | diaryofagianna |
| 2026-12-25 | bỏ `test-unit-061` khỏi `req-seat-010`: id chưa từng có trong `tests/`, phần chặn trùng con giáp do `test-proto-015` kiểm ở tầng room | diaryofagianna |
| 2026-12-25 | hạ `test-e2e-010` của `req-seat-006` xuống `(chưa cấp)` vì chưa viết: 50 vẫn ghi `dự kiến: e2e-010`; hai vế engine đã có assert trong `tests/v11.test.mjs` (leave forfeits / rejects repeat leave / no_human_remaining) và fixture `009-forfeit-last.json`, chỉ chưa gắn id; vế thu hồi resume token thì chưa | diaryofagianna |
| 2026-12-25 | bảng yêu cầu của tài liệu này nằm trong phạm vi cổng `check:trace:audit`, id khai ở cột test mà không có trong `tests/` sẽ làm CI đỏ | diaryofagianna |
| 2026-12-26 | DIA-184: bổ sung bước huỷ sẵn sàng qua `ready: false` (trở về `waiting`, `startmatch` bị từ chối), nút lobby không còn `aria-pressed` gây nhiễu | diaryofagianna |
