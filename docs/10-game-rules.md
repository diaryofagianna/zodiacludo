# 10 · game rules

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 03 | adr-0002, adr-0040 | 2026-12-22 |

> mục đích: định nghĩa chính xác luật chơi để engine và bot cài đặt không cần đoán.
> ngoài phạm vi: cách cài đặt (xem 11) và giao diện (xem 20).

yêu cầu miền `req-rule-001`…`req-rule-020` và `req-dice-001`…`req-dice-011` phát biểu ở cuối tài liệu này; 01 trích chúng trong acceptance criteria.

## tổng quan ván chơi

- 2–4 ghế, mỗi ghế 4 quân ngựa, định danh `pieceid = seat * 4 + k`, `k ∈ [0,3]`. mục tiêu: đưa cả 4 quân hoàn tất trước đối thủ.
- đường chạy ngoài 52 ô, đánh số 0–51 theo chiều kim đồng hồ, mỗi ô tối đa một quân.
- mỗi ghế có một chuồng 4 quân, một ô xuất phát, một ô cửa và một đường đích riêng 6 nấc.
- một hoặc hai xúc xắc, chọn trước khi bắt đầu và không đổi giữa trận.
- mọi quyết định về xúc xắc, lượt, nước đi và trạng thái ghế do server đưa ra.
- thứ tự lượt: `0 → 1 → 2 → 3 → 0` (theo chiều kim đồng hồ, trùng chiều vòng chính).
- bản hiện thực của hình học là `boardGeometry.ts` ở client: 52 toạ độ ô trên lưới 15×15, `startTrackIndex` 0/13/26/39, `gateTrackIndex` 51/12/25/38, `finishCells` đúng 6 ô. hằng số `CLOCKWISE_SEATS = [3, 0, 1, 2]` là cùng vòng đó nhưng bắt đầu từ ghế 3, không phải thứ tự lượt khác. đổi hình học thì phải sửa cả tài liệu này và file đó (dự kiến: unit-055).
- **một ván (match)**: 2–4 người, mỗi người 4 quân, chơi trên bàn 15×15, kết thúc khi xác định được thứ hạng.

### thiết lập trận

- số người chơi: 2, 3 hoặc 4.
- ghế sử dụng: 2 người → ghế 0 và 2; 3 người → ghế 0, 1, 2; 4 người → cả bốn.
- gán ghế:
  - bot và tại chỗ: người chơi chọn trên màn hình thiết lập; mặc định người đầu tiên nhận ghế đầu trong danh sách.
  - online: chủ phòng gán; mặc định theo thứ tự tham gia.
- lượt đi theo chiều kim đồng hồ qua các ghế đang dùng.
- người đi trước: ngẫu nhiên, hoặc do chủ phòng (online) / người chơi (bot, tại chỗ) chỉ định.
- một xúc xắc sáu mặt, hoặc biến thể hai xúc xắc. chế độ xúc xắc chọn trước khi bắt đầu và không đổi giữa trận. hai xúc xắc là mặc định (adr-0047); một xúc xắc là **biến thể ván dài** (adr-0050): mô phỏng 1000 ván 4 ghế cho thấy trung vị 1903 lượt gốc so với 1125 của hai xúc xắc, và 44,8% ván chạm trần 2000 lượt so với 6,1%. người chơi vẫn chọn được một xúc xắc, nhưng nhãn ở màn chọn luật và hộp luật phải ghi rõ ván dài.
- đồng hồ lượt: chỉ ở chế độ online, 20/30/60 giây, mặc định 30.
- 12 con giáp chỉ là ngoại hình đại diện, **must not** ảnh hưởng màu ghế, luật hay xác suất.

## hình học bàn cờ

### vòng ngoài

```
global index:   0 ... 12 | 13 ... 25 | 26 ... 38 | 39 ... 51
ghế sở hữu đoạn:  ghế 0  |   ghế 1   |   ghế 2   |   ghế 3
ô xuất phát:        0    |    13     |    26     |    39
ô cửa:             51    |    12     |    25     |    38
```

- 52 ô, chỉ số `g ∈ [0, 51]`, đi theo chiều kim đồng hồ.
- mỗi ô chứa **tối đa một quân**, không phân biệt ghế.
- **không có ô an toàn.** mọi ô trên vòng ngoài, kể cả ô xuất phát và ô cửa, đều có thể bị bắt.
- không có khái niệm blockade nhiều quân: một quân bất kỳ đã chặn đường.

### ghế và ánh xạ

| ghế | màu | ký hiệu | ô xuất phát | ô cửa |
| --- | --- | --- | --- | --- |
| 0 | đỏ | tròn | 0 | 51 |
| 1 | xanh lá | vuông | 13 | 12 |
| 2 | vàng | tam giác | 26 | 25 |
| 3 | xanh dương | thoi | 39 | 38 |

công thức:

```
start(k) = 13k
gate(k)  = (13k + 51) mod 52
```

mỗi ghế sở hữu đoạn `[13k, 13k+12]` (13 ô), nhưng quân của ghế `k` đi hết một vòng 52 ô rồi mới vào đường đích.

### toạ độ vòng ngoài `o`

`o` là vị trí của quân trên vòng ngoài, **không phải** số pip đã đi:

- `o = 0`: ô xuất phát của ghế.
- `o = 51`: ô cửa của ghế.
- mỗi pip làm `o` tăng 1.
- vị trí toàn cục: `g = (13k + o) mod 52`.
- khoảng cách từ ô xuất phát tới ô cửa là **51 pip**, không phải 52.
- quân **must not** vượt quá `o = 51`; nước đi vượt ô cửa là không hợp lệ.

### đường đích

- mỗi ghế có đường đích riêng 6 nấc, đánh số `s ∈ [1, 6]`.
- đường đích là riêng tư: chỉ chứa quân của ghế đó, không bị bắt, không chặn đối thủ.
- mỗi quân được giao một **nấc đích** khi lần đầu vào đường đích thành công, theo thứ tự `6, 5, 4, 3`.
- quân đứng đúng nấc đích được giao bị **khoá** và được tính là hoàn tất.
- quân **must not** vượt quá nấc đích được giao.

### sức chứa

| vùng | số quân tối đa |
| --- | --- |
| một ô vòng ngoài | 1 (bất kỳ ghế) |
| một nấc đường đích | 1 quân của ghế sở hữu |
| chuồng | 4 quân của ghế |
| đích (đã hoàn tất) | 4 quân của ghế |

## xúc xắc

### phiên tung

mỗi lần tung tạo một **phiên tung** (`rollid`) gồm:

- hai giá trị `d1`, `d2`;
- viên nào đã dùng;
- chế độ `sum` hoặc `split`;
- số bonus đã dùng trong lượt.

server tung đồng thời hai xúc xắc. client không gửi giá trị xúc xắc.

### xuất quân với hai xúc xắc

- được xuất quân nếu **ít nhất một** xúc xắc ra 1 hoặc 6, **hoặc** `d1 = d2`.
- mỗi lần tung chỉ xuất được **tối đa một** quân.
- chọn xuất quân thì **toàn bộ** phiên tung được dùng cho hành động đó; số còn lại không cộng cho quân khác.

### dùng tổng (`sum`)

- một nước đi duy nhất với số bước `d1 + d2` trên một quân.
- hành động tiêu thụ cả hai viên.
- nếu không có nước đi hợp lệ bằng tổng, chỉ còn phương án tách.

### tách viên (`split`) và ràng buộc cực đại

- tối đa hai nước đi, mỗi viên dùng đúng một lần.
- thứ tự và quân do người chơi chọn; có thể cùng một quân hoặc hai quân khác nhau.
- server tính toàn bộ chuỗi tách hợp lệ và **chỉ chấp nhận chuỗi dùng được số viên lớn nhất có thể**.
- đây là điều kiện **toàn cục**, không tham lam: dùng viên 1 trước có thể làm viên 6 không dùng được, trong khi dùng viên 6 trước thì cả hai đều dùng được.
- server **must** từ chối nước đi đầu không thuộc bất kỳ chuỗi cực đại nào.
- nếu nhiều chuỗi dài bằng nhau, người chơi được chọn.
- sau mỗi nước đi, server tính lại bàn cờ và khả năng dùng viên còn lại, rồi cho client biết viên nào còn dùng được.
- nếu một viên chưa đi được nhưng viên kia đi được, người chơi dùng viên kia trước rồi kiểm tra lại.
- server tự quyết định phiên tung đã kết thúc hay chưa; client **must not** có lệnh bỏ viên còn đi được.

thuật toán tham chiếu:

```
enumerate(state, diceavailable) -> danh sách chuỗi (mỗi chuỗi là list move)
  nếu không còn viên: trả [[]]
  kết quả = []
  với mỗi viên d còn dùng:
    với mỗi move hợp lệ với d:
      với mỗi đuôi trong enumerate(apply(move), diceavailable \ {d}):
        kết quả += [[move] + đuôi]
  trả kết quả

maxlen = max(len(chuỗi))
firstmoves hợp lệ = { chuỗi[0] : len(chuỗi) == maxlen }
```

### không vào đường đích trong cùng phiên tung

- nếu viên thứ nhất đưa một quân tới **ô cửa**, viên thứ hai trong cùng phiên tung **must not** đưa chính quân đó vào đường đích.
- lý do: luật yêu cầu một lần tung **sau** khi tới cửa (xem vào đường đích).
- viên còn lại vẫn dùng được cho quân khác nếu có nước hợp lệ.
- lần tung thưởng sau đó là một phiên tung mới và được vào đường đích bình thường.
- quân đã ở ô cửa **trước khi** phiên tung bắt đầu **may** vào đường đích bằng viên đầu tiên của phiên.

## di chuyển quân

### xuất quân (deploy)

- một quân xuất chuồng bằng cách đặt lên ô xuất phát riêng của người chơi.
- kết quả **1 hoặc 6** cho phép đưa một quân từ chuồng ra ô xuất phát.
- nếu ô xuất phát đang có quân **cùng phe** → không thể xuất quân.
- nếu ô xuất phát có quân **đối thủ** → xuất quân ăn quân đó.
- kết quả dùng để xuất quân **must not** đồng thời di chuyển quân vừa thêm.
- xuất quân tiêu thụ lần tung; không còn hành động nào khác.

### di chuyển (piece movement)

- quân trên vòng ngoài tại `o`, tung `r`: vị trí mới `o' = o + r`.
- hợp lệ khi và chỉ khi:
  1. `o' ≤ 51` (không vượt ô cửa).
  2. mọi ô `o+1 .. o'-1` trống.
  3. ô đích không có quân cùng phe.
  4. nếu ô đích có quân đối thủ → bắt quân.
- `o' = 51` đưa quân tới ô cửa; quân **must not** vào đường đích trong cùng lần tung đó.
- nếu không có nước đi hợp lệ nào, người chơi mất lần di chuyển hiện tại.
- mỗi lần tung chỉ thực hiện **đúng một** hành động: xuất quân **hoặc** di chuyển một quân. nếu cả hai hợp lệ, người chơi chọn.

### quy tắc 6

- đổ 6 → được đổ tiếp (extra roll) và được phép deploy; ở chế độ một xúc xắc đây chính là lượt thưởng (xem mục bonus).
- ba lần 6 liên tiếp trong **cùng một lượt** → lượt kết thúc ngay, lần 6 thứ ba **must not** tạo ra nước đi.
- bộ đếm "6 liên tiếp" reset khi: lượt kết thúc, hoặc đổ ra giá trị khác 6.

## đá quân và ô an toàn

### không có ô an toàn

mọi ô trên vòng ngoài, kể cả ô xuất phát và ô cửa của mọi ghế, đều có thể bị bắt. không có ô an toàn, không có blockade nhiều quân.

### vòng ngoài

- quân **must not** đi xuyên qua bất kỳ quân nào, kể cả quân cùng phe và quân đối thủ.
- mọi ô nằm giữa ô xuất phát của nước đi và ô đáp **must** trống.
- quân **must not** kết thúc ở ô đang có quân cùng phe.
- đáp xuống ô có quân đối thủ sẽ **bắt** quân đó về chuồng; quân bị bắt mất toàn bộ tiến độ và phải xuất quân lại từ đầu.
- nếu một quân đối thủ chắn giữa đường, nước đi không hợp lệ; người chơi chọn quân khác nếu còn nước hợp lệ.

### đường đích

- quân **must not** đi xuyên qua quân cùng phe.
- quân **must not** đáp lên nấc đã có quân cùng phe.
- không có bắt quân trong đường đích.
- vì không được vượt nhau, quân vào sau không bao giờ vượt được quân vào trước.

### ghi nhận

mỗi lần bắt quân **must** được ghi trong event `moved` với `captured = true` và `capturedPieceId`; không có event riêng cho bắt quân. định dạng event thuộc 11.

## bonus

- **một xúc xắc:** lần tung ra **6** thì được thêm một lần tung.
- **hai xúc xắc:** lần tung là **bộ đôi** (`d1 = d2`) hoặc **cặp 1 và 6** thì được thêm một lần tung.
- một lượt gốc có tối đa **ba** lần tung: lần ban đầu và tối đa hai lần thưởng.
- lần thưởng chỉ diễn ra sau khi toàn bộ hành động của lần tung hiện tại hoàn tất.
- điều kiện thưởng ở lần tung thứ ba **must not** tạo thêm lượt.
- ở chế độ một xúc xắc, ba lần 6 liên tiếp trong cùng một lượt kết thúc lượt ngay và lần 6 thứ ba **must not** tạo ra nước đi (quy tắc 6).
- với **hai xúc xắc**, nếu người chơi không có nước đi hợp lệ nhưng kết quả vẫn đủ điều kiện thưởng, lần thưởng **must** vẫn được thực hiện; với **một xúc xắc**, lần tung ra 6 mà không có nước hợp lệ thì mất lượt, không nhận thưởng (e1).
- bộ đếm lượt thưởng reset khi quyền đi chuyển sang người kế tiếp.

## thắng và xếp hạng trong ván

### vào đường đích

- quân phải đi hết 52 ô ngoài và dừng **đúng ô cửa** (`o = 51`) thì mới được vào đường đích ở **một lần tung sau đó**.
- quân **must not** đi quá ô cửa. nếu kết quả vượt qua ô cửa mà không đáp đúng ô cửa, nước đi không hợp lệ và quân đứng yên.
- từ ô cửa, giá trị di chuyển `r` đưa quân vào nấc `r`.
- nếu `r` lớn hơn nấc đích được giao thì nước đi không hợp lệ.

### gán nấc đích

- bốn quân lần lượt được giao nấc đích `6`, `5`, `4`, `3` tại thời điểm quân **lần đầu vào đường đích thành công**.
- gán đích chỉ được thực hiện **sau khi** server xác nhận nước đi hợp lệ.
- nếu một quân cố vào với `r` lớn hơn nấc kế tiếp sẽ được giao, nước đi không hợp lệ và nấc đó **không** bị tiêu thụ.

### di chuyển trong đường đích

quân đang ở nấc `s`, di chuyển thêm `r`:

| điều kiện | kết quả |
| --- | --- |
| `s + r < target` | dừng tạm tại `s + r` |
| `s + r = target` | hoàn tất, quân bị khoá |
| `s + r > target` | nước đi không hợp lệ |
| có quân cùng phe trên `s+1 .. s+r` | nước đi không hợp lệ |

### thắng

- người chơi thắng khi cả bốn quân đều hoàn tất, tức là đứng đúng các nấc đích `6`, `5`, `4`, `3`.
- quân hoàn tất không di chuyển nữa và không bị bắt.

**bất biến:** vì quân không được vượt nhau trong đường đích, thứ tự vào đường đích được bảo toàn — quân vào trước luôn ở phía trước. nhờ đó quân vào đầu tiên (đích 6) không bao giờ bị quân sau chặn đường. bộ kiểm thử **must** kiểm tra bất biến này.

### kết thúc ván

ván kết thúc ngay khi xảy ra một trong các điều kiện:

1. một ghế hoàn thành cả bốn quân.
2. ván đạt **2000 lượt gốc** (`turn_cap`); ghế dẫn đầu xếp hạng thắng, xem mục "trần lượt".
3. không còn ghế người thật nào chưa `forfeited` có thể quay lại trận.

`native-bot` có thể hoàn thành quân và có thể là nguyên nhân kết thúc ván, nhưng không phải người chơi thật, không nhận hạng người chơi, không được ghi điểm và không được tính là người thắng người thật.

nếu `native-bot` hoàn thành trước, server vẫn phát `matchended` với `humanwinnerseat = null`.

nếu một ghế người thật hoàn thành trước, server đặt `humanwinnerseat` bằng ghế đó và phát `matchended` ngay; không phát thêm lượt, lần tung hay nước đi sau sự kiện này.

### phân loại ghế khi kết thúc

| nhóm | điều kiện |
| --- | --- |
| **a — người thật hợp lệ** | `seattype = human` và `humanstatus != forfeited` |
| **b — người thật đã bỏ** | `seattype = human` và `humanstatus = forfeited` |
| **excluded — bot cấu hình** | `seattype = native-bot` |

- ghế người thật bị bot tiếp quản do hết giờ hoặc mất kết nối vẫn thuộc nhóm a nếu `humanstatus != forfeited`. `controller = bot` **không** đổi nhóm.
- ghế `forfeited` thuộc nhóm b bất kể bot đã đạt tiến độ nào sau khi tiếp quản.
- `native-bot` bị loại khỏi thứ hạng người chơi; `rank = null`, `rankingeligible = false`.

thời gian và phép chuyển của `controller`, `humanstatus`, `botreason` thuộc 31; tài liệu này chỉ dùng chúng để xếp hạng.

### thứ tự xếp hạng

1. mọi ghế nhóm a xếp trên mọi ghế nhóm b.
2. trong cùng nhóm: số quân hoàn tất nhiều hơn xếp cao hơn.
3. nếu bằng: tổng điểm tiến độ của các quân **chưa hoàn tất** cao hơn xếp cao hơn.
4. nếu cả hai bằng: các ghế **đồng hạng**.

`rank` là thứ hạng cạnh tranh; `tiedrank` dùng cùng giá trị cho các ghế đồng hạng. với `native-bot`, cả hai là `null`.

### điểm tiến độ

| trạng thái quân | điểm |
| --- | --- |
| trong chuồng | `0` |
| trên vòng ngoài tại `o` | `o + 1` |
| trong đường đích tại `s` | `52 + s` |
| đã hoàn tất | không cộng |

`progresspoints` của ghế là tổng điểm của các quân **chưa hoàn tất**. quân bị bắt về chuồng có điểm `0`.

### trường hợp đặc biệt

| tình huống | `reason` | xử lý |
| --- | --- | --- |
| ghế người thật hoàn thành 4 quân | `human_finished` | `humanwinnerseat` = ghế đó |
| `native-bot` hoàn thành 4 quân trước | `native_bot_finished` | `humanwinnerseat = null`, `rankingeligible = false` |
| chạm 2000 lượt gốc | `turn_cap` | xếp hạng theo trạng thái ngay trước khi kết thúc; ghế dẫn đầu (quân về đích, rồi điểm tiến độ) thắng, đồng hạng ở đầu bảng thì hoà; không phát thêm lượt thưởng |
| ≥ 1 ghế người thật `forfeited` và chỉ còn 1 ghế người thật chưa `forfeited` | `remaining_human_wins` | ghế còn lại thắng, kể cả khi đang do bot điều khiển |
| mọi ghế người thật đều `forfeited` | `no_human_remaining` | không có người thắng hợp lệ; ghế người thật xếp trong nhóm b để lưu lịch sử |

điều kiện "có ít nhất một ghế người thật đã forfeited" là bắt buộc: nếu thiếu, ván một người thật đấu ba bot sẽ kết thúc ngay khi bắt đầu.

### sự kiện `matchended`

server phát **một** sự kiện `matchended` duy nhất cho mỗi ván:

```
type matchended = {
  type: "matchended";
  seq: number;
  matchid: string;
  reason:
    | "human_finished"
    | "native_bot_finished"
    | "turn_cap"
    | "remaining_human_wins"
    | "no_human_remaining";
  humanwinnerseat: number | null;
  rankingeligible: boolean;
  seats: array<{
    seat: number;
    seattype: "human" | "native-bot";
    humanstatus?: "connected" | "disconnected" | "forfeited";
    controller: "human" | "bot";
    completedpieces: number;
    progresspoints: number;
    rank: number | null;
    tiedrank: number | null;
    rankinggroup: "a" | "b" | "excluded";
    rankingeligible: boolean;
  }>;
};
```

## trần lượt

- mỗi ván có trần **2000 lượt gốc** (adr-0041, thay 400 của adr-0019); mỗi lượt của một người chơi tính là 1.
- khi đạt trần, ván kết thúc với `turn_cap` và **ghế dẫn đầu thắng**: so số quân về đích, rồi `progresspoints`, đúng thứ tự xếp hạng. ghế bot cũng được so sánh (nếu không, một người thật đấu ba bot sẽ luôn thắng khi chạm trần). ghế người thật `forfeited` không đủ điều kiện. đồng hạng ở đầu bảng thì không có người thắng (hoà). trong code là `turnCapWinner` ở `src/game/rules.ts`.
- luật chặn đường không tạo bế tắc vĩnh viễn trên vòng ngoài, vì quân đứng đầu mỗi chuỗi luôn có khoảng trống phía trước. trần lượt là biện pháp an toàn và là điều kiện kết thúc bắt buộc để server không giữ phòng vô hạn.
- trần 2000 không rút ngắn biến thể một xúc xắc: `test-sim-002` (1000 ván 4 ghế, `1 smart + 3 casual`) đo 448/1000 ván một xúc xắc kết thúc bằng `turn_cap` so với 61/1000 của hai xúc xắc, và trung vị của ván một xúc xắc là 1903 lượt nên phần lớn ván tự nó đã gần chạm trần. hướng giải quyết đã chốt là công bố một xúc xắc là biến thể ván dài (adr-0050), **không** đổi `TURN_CAP` và không đổi dải thắng của bot (adr-0038); muốn rút ngắn thật sự phải sửa luật làm ván tự kết thúc sớm hơn (ô an toàn, cho vượt — adr-0041 còn để ngỏ) rồi mô phỏng riêng.

## edge cases

| # | tình huống | hành vi |
| --- | --- | --- |
| e1 | tung 6 nhưng không còn nước hợp lệ | mất lượt (1 xúc xắc); với 2 xúc xắc vẫn nhận thưởng nếu đủ điều kiện |
| e2 | ô xuất phát có 2 quân (không thể) | bất biến: mỗi ô tối đa 1 quân |
| e3 | quân ở `o = 50`, tung 3 | vượt ô cửa → không hợp lệ |
| e4 | quân ở ô cửa, tung 6 khi nấc kế tiếp là 5 | không hợp lệ; nấc 5 không bị tiêu thụ |
| e5 | hai quân cùng đích đến | không thể: mỗi ô/nấc tối đa 1 quân |
| e6 | phiên tung 2 viên, viên đầu tới cửa | viên hai không được đưa chính quân đó vào đích |
| e7 | hết giờ khi chưa tung | server tự tung và tự đi |
| e8 | `take_control` khi đang là lượt của bot | bot hoàn tất lượt, quyền về từ lần tung kế tiếp |
| e9 | tất cả người thật rời | `no_human_remaining`, phòng đóng sau thời hạn khôi phục |
| e10 | client gửi move với `rollid` cũ | `stale_roll`, không đổi trạng thái |
| e11 | client gửi lệnh với `controllerepoch` cũ | `stale_controller_epoch`, không đổi trạng thái |
| e12 | ván chạm 2000 lượt khi nhiều ghế đồng điểm | đồng hạng theo mục thứ tự xếp hạng; nếu đồng hạng ở đầu bảng thì hoà (`winner = null`) |

## biến thể luật

| tùy chọn | mặc định | ảnh hưởng | release |
| --- | --- | --- | --- |
| số xúc xắc | 2 | 1: xuất quân bằng 1 hoặc 6, thưởng lần tung khi ra 6; **biến thể ván dài** — trung vị 1903 lượt, 44,8% chạm trần (adr-0050); 2: xuất quân khi có 1, 6 hoặc bộ đôi, có tổng/tách, thưởng lần tung khi bộ đôi hoặc cặp 1–6 | v1.0 |
| số người chơi | 4 | 2 người dùng ghế 0 và 2; 3 người dùng ghế 0, 1, 2 | v1.0 |
| người đi trước | ngẫu nhiên | ngẫu nhiên hoặc chỉ định | v1.0 |
| đồng hồ lượt | 30 giây | chỉ chế độ online; 20/30/60 | v1.1 |

## ví dụ

**ví dụ 1 — xuất quân và bắt quân (1 xúc xắc)**

```
ghế 0 tung 6. quân 0-0: chuồng -> ô 0 (ô xuất phát, đang có quân ghế 3).
quân ghế 3 bị bắt về chuồng. quân 0-0 không di chuyển thêm trong lần tung này.
```

**ví dụ 2 — chặn đường**

```
ghế 0 có quân tại o=3. ghế 2 có quân tại global 6 (o của ghế 0 là 6).
ghế 0 tung 5: đường đi qua o=4,5,6,7,8. o=6 bị chặn -> nước đi không hợp lệ.
```

**ví dụ 3 — vào đích**

```
quân ghế 1 đang ở ô cửa (o=51). tung 4, nấc kế tiếp được giao là 5.
quân vào nấc 4 (dừng tạm). lần tung sau, tung 1 -> hoàn tất tại nấc 5.
```

**ví dụ 4 — ràng buộc cực đại (2 xúc xắc)**

```
tung 1 và 6. quân a ở o=40, quân b ở o=45, ô 46..51 trống.
dùng 1 trước: a tới o=41. sau đó 6: a tới 47 -> dùng cả hai viên (hợp lệ).
dùng 6 trước: a tới 46. sau đó 1: a tới 47 -> cũng dùng cả hai viên.
nếu dùng 1 cho quân b (45 -> 46), sau đó 6: b tới 52 -> vượt cửa, không hợp lệ.
vậy nước 1->b không thuộc chuỗi cực đại nào và bị từ chối.
```

**ví dụ 5 — thưởng lượt**

```
tung bộ đôi 3-3. người chơi dùng tổng 6 để đi một quân.
hết hành động -> được tung thưởng. tổng cộng tối đa 3 lần tung trong lượt.
```

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-rule-001 | 52 ô, chỉ số 0–51, tối đa một quân/ô | test-prop-001 |
| req-rule-002 | `start(k)=13k`, `gate(k)=(13k+51) mod 52` | test-unit-010 |
| req-rule-003 | ghế dùng theo số người 2/3/4 | dự kiến: unit-018 |
| req-rule-004 | lượt đi theo chiều kim đồng hồ qua ghế đang dùng | dự kiến: unit-018 |
| req-rule-005 | xuất quân bằng 1 hoặc 6 (1 xúc xắc) | test-unit-011 |
| req-rule-006 | xuất quân bắt quân đối thủ, chặn bởi quân mình | test-unit-011 |
| req-rule-007 | mỗi lần tung một hành động | test-unit-019 |
| req-rule-008 | không đi xuyên qua bất kỳ quân nào | test-unit-012 |
| req-rule-009 | không đáp lên quân cùng phe | dự kiến: unit-089 |
| req-rule-010 | bắt quân đối thủ, mất toàn bộ tiến độ | test-unit-011 |
| req-rule-011 | đường đích riêng tư, không bắt, không chặn đối thủ | test-unit-013 |
| req-rule-012 | chỉ vào đích từ ô cửa, ở lần tung sau, không vượt cửa | test-unit-013 |
| req-rule-013 | gán nấc đích 6, 5, 4, 3 theo thứ tự vào | test-unit-014 |
| req-rule-014 | không vượt nhau trong đường đích | test-prop-003 |
| req-rule-015 | khoá quân tại nấc đích | test-unit-015 |
| req-rule-016 | thắng khi cả 4 quân hoàn tất | test-unit-015 |
| req-rule-017 | trần 2000 lượt gốc; chạm trần thì ghế dẫn đầu thắng | test-unit-016 |
| req-rule-018 | ghế `forfeited` xếp sau ghế người thật chưa forfeit | test-unit-017 |
| req-rule-019 | không có ô an toàn | test-unit-022 |
| req-rule-020 | kết quả dùng xuất quân không di chuyển quân vừa thêm | test-unit-019 |
| req-dice-001 | server sinh xúc xắc; kết quả đã xác nhận ghi trong event log; seed không công bố | test-prop-004 |
| req-dice-002 | một hoặc hai xúc xắc, chọn trước trận, không đổi giữa trận; một xúc xắc là biến thể ván dài và phải được nhãn rõ ở màn chọn luật (adr-0050) | (chưa cấp) |
| req-dice-003 | server tung đồng thời hai xúc xắc; client không gửi giá trị | test-prop-004 |
| req-dice-004 | hai xúc xắc: xuất quân khi có 1, 6 hoặc bộ đôi; tối đa một quân mỗi lần tung; chọn xuất quân thì dùng cả phiên | test-unit-025 |
| req-dice-005 | dùng tổng `d1 + d2` trên một quân, tiêu thụ cả hai viên | test-unit-026 |
| req-dice-006 | tách viên: tối đa hai nước đi, mỗi viên một lần, thứ tự và quân do người chơi chọn | (chưa cấp) |
| req-dice-007 | server tính toàn bộ chuỗi hợp lệ và cho client biết viên nào còn dùng được sau mỗi nước | dự kiến: unit-027 |
| req-dice-008 | chỉ chấp nhận chuỗi dùng số viên cực đại; nhiều chuỗi bằng nhau thì người chơi chọn | test-unit-020 |
| req-dice-009 | không có lệnh bỏ viên còn dùng được; server quyết định phiên tung kết thúc | dự kiến: unit-028 |
| req-dice-010 | không vào đường đích trong cùng phiên tung sau khi viên trước đưa quân tới cửa | test-unit-021 |
| req-dice-011 | lượt thưởng: một xúc xắc khi ra 6, hai xúc xắc khi bộ đôi hoặc cặp 1–6; tối đa ba lần tung mỗi lượt gốc; điều kiện ở lần thứ ba không tạo thêm | test-unit-024, test-unit-029 |
| req-rule-021 | không có nước hợp lệ thì lượt kết thúc ngay, không chờ người chơi | dự kiến: unit-053 |
| req-rule-022 | không tồn tại trạng thái treo lượt: mọi lượt đều kết thúc bằng nước đi hoặc hết lượt | test-unit-082; dự kiến: prop-005 |

### yêu cầu cũ đã xử lý

bản luật gốc có sáu dòng chưa cấp id. kết luận:

| phát biểu | kết luận | nơi phát biểu |
| --- | --- | --- |
| không có nước hợp lệ → kết thúc lượt ngay | nhận | `req-rule-021` |
| không tồn tại trạng thái treo lượt (deadlock) | nhận, là bất biến | `req-rule-022` |
| 2/3/4 người dùng cùng engine | nhận, đã nằm trong ràng buộc kiến trúc | `req-rule-003` và nguyên tắc một engine ở 11 |
| forfeit xếp cuối + trừ elo | tách đôi: xếp cuối nhận, trừ elo bỏ | `req-rule-018`; điểm xếp hạng theo [adr-0008](adr/ADR-0008-leaderboard-scoring.md) |
| turn timer 30 s cho từng thao tác | bỏ, mâu thuẫn 01 | 01 §4 và 31: 20/30/60 mỗi lượt gốc, chỉ online |
| 12 cung hoàng đạo gán theo seed | bỏ, mâu thuẫn 01 | 01 §5.2: người chơi tự chọn con giáp, chỉ là hiển thị |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | điền toàn bộ luật: hình học 52 ô, ánh xạ ghế, toạ độ `o`, đường đích 6 nấc, di chuyển, đá quân, bonus, thắng và xếp hạng a/b, trần 400 lượt, 12 edge case, 5 ví dụ, 31 yêu cầu | openhands |
| 2026-12-20 | ghi rõ 6 dòng yêu cầu cũ chưa cấp id và chỗ mâu thuẫn với 01 | openhands |
| 2026-12-20 | cấp `req-rule-021`, `req-rule-022` và đóng bốn dòng cũ còn lại kèm lý do | openhands |
| 2026-12-20 | bắt quân ghi trong `moved`, bỏ event `captured` riêng theo 11 | openhands |
| 2026-12-21 | trần 400 → 2000 lượt gốc; chạm trần thì ghế dẫn đầu xếp hạng thắng thay vì hoà (adr-0041) | claude |
| 2026-12-20 | ghi bản hiện thực hình học `boardGeometry.ts` và cách đọc `CLOCKWISE_SEATS` | openhands |
| 2026-12-21 | một xúc xắc thưởng lần tung khi ra 6 theo [adr-0040](adr/ADR-0040-bonus-roll-on-six-one-die.md): sửa mục bonus, quy tắc 6, biến thể luật và `req-dice-011` | diaryofagianna |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | mặc định hai xúc xắc theo [adr-0047](adr/ADR-0047-default-two-dice.md) | diaryofagianna |
| 2026-12-25 | bảng yêu cầu hết id ma: 13 ô hạ xuống `dự kiến:`, `req-rule-008` repoint sang `test-unit-012` (test mang tag `ac-11`), `req-rule-022` ghi `test-unit-082` đang có kèm `dự kiến: prop-005`; ghi chú hình học ở đầu tài liệu cũng hạ `unit-055` về dự kiến. Cổng `check:trace:audit` nay chặn bảng này | diaryofagianna |
| 2026-12-25 | đối chiếu lại `req-rule-009`/`req-rule-010` với tag thật: `test-unit-012` chỉ mang `[req-rule-008][req-rule-012]` nên `req-rule-009` hạ về `dự kiến: unit-089` (cấp id giữ chỗ, chưa có test nào kiểm đáp lên quân cùng phe), `req-rule-010` trỏ `test-unit-011` (test mang tag `[req-rule-010]` khi bắt quân ở ô xuất phát); danh mục `docs/50` sửa theo | diaryofagianna |
| 2026-12-27 | DIA-183: công bố một xúc xắc là biến thể ván dài theo [adr-0050](adr/ADR-0050-one-die-long-mode-scope.md) — thêm số liệu nhịp ván vào §tổng quan ván chơi, §trần lượt, bảng biến thể luật và `req-dice-002`; không đổi `TURN_CAP`, không đổi dải adr-0038 | diaryofagianna |
| 2026-12-28 | DIA-187: repoint 7 yêu cầu còn `dự kiến:` sang test thật vừa viết — `req-rule-001` → `test-prop-001`, `req-rule-002` → `test-unit-010`, `req-rule-007` và `req-rule-020` → `test-unit-019`, `req-rule-014` → `test-prop-003`, `req-rule-015`/`req-rule-016` → `test-unit-015`, `req-rule-019` → `test-unit-022` | diaryofagianna |
