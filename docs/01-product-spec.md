# 01 · product spec

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 03, 10, 30, 31 | adr-0001, adr-0006, adr-0049 | 2026-12-25 |

> mục đích: nói rõ sản phẩm là gì, cho ai, đến đâu thì xong từng release.
> ngoài phạm vi: cách làm kỹ thuật (xem 02) và luật chơi chi tiết (xem 10). thuật ngữ dùng trong tài liệu này nằm ở 03.

## 1. tầm nhìn

zodiac ludo là trò chơi đua quân lấy cảm hứng từ ludo, với bàn cờ 3d, chủ đề 12 con giáp và các chế độ chơi đấu với bot, chơi luân phiên trên cùng thiết bị hoặc tạo phòng riêng online, tối ưu cho điện thoại. người chơi có thể:

- chơi một mình với bot, hoàn toàn ngoại tuyến sau lần tải đầu;
- chơi luân phiên 2–4 người trên cùng một thiết bị;
- tạo phòng riêng online 2–4 người, mời bạn bằng mã hoặc liên kết, và quay lại trận sau khi mất kết nối.

bốn mục tiêu trải nghiệm:

1. **vào chơi nhanh** — không cần tài khoản, không cần cài đặt.
2. **luật rõ, thao tác thuận tiện** — một chạm để đi quân, xem luật ngay trong game.
3. **công bằng** — xúc xắc do server quyết định, có thể kiểm chứng công khai.
4. **trận online bền** — mất mạng 60 giây vẫn chơi tiếp được, không mất trạng thái.

## 2. nguyên tắc thiết kế

| nguyên tắc | hệ quả |
| --- | --- |
| không bắt buộc đăng ký | guest chơi được mọi chế độ; tài khoản chỉ để đồng bộ và xếp hạng |
| server có thẩm quyền | client gửi ý định, không bao giờ gửi kết quả xúc xắc hay kết quả trận |
| mobile-first | màn hình dọc là chính; vùng chạm ≥ 44 × 44 px; chữ ≥ 16 px |
| một hành động, một chạm | chạm quân hợp lệ là đi ngay, không có bước xác nhận |
| trạng thái ghế tường minh | bốn trường `seattype`, `controller`, `humanstatus`, `botreason` tách biệt |
| thời gian do server | client không tự đếm deadline hay tự suy ra ghế đã chuyển bot |
| ngoại hình không ảnh hưởng luật | 12 con giáp, skin quân, xúc xắc chỉ là hiển thị |

## 3. đối tượng người dùng

| persona | nhu cầu chính | ràng buộc |
| --- | --- | --- |
| **người chơi khách** | vào chơi ngay, không đăng ký; dùng tên hiển thị và guest id tự động | dữ liệu cục bộ mất khi xoá dữ liệu trình duyệt |
| **người chơi có tài khoản** | đồng bộ tiến trình, lịch sử, thành tích giữa các thiết bị | liên kết từ thiết bị đang giữ dữ liệu guest |
| **chủ phòng** | chọn thiết lập, gán ghế, mời bạn, bắt đầu, xoá phòng khi chưa chơi | chỉ bắt đầu khi mọi người thật đã sẵn sàng |
| **nhóm chơi tại chỗ** | 2–4 người chung một máy, chuyền tay | có tuỳ chọn ẩn bàn cờ / màn hình chuyển lượt |
| **người chơi mobile** | một tay, màn hình dọc, mạng chập chờn | 44 px, giảm chuyển động, khoá camera |

## 4. chế độ chơi

| chế độ | người | yêu cầu |
| --- | --- | --- |
| **đấu với bot** | 1 người + bot | chọn 2/3/4 ghế, chọn ghế/màu mình cầm, mức bot `casual`/`smart` cho từng ghế bot; chơi offline hoàn toàn sau khi tải |
| **chơi tại chỗ** | 2–4 người | pass-and-play cùng thiết bị; tuỳ chọn ẩn bàn cờ hoặc màn hình chuyển lượt |
| **phòng online riêng** | 2–4 người | tạo bằng mã 6 ký tự hoặc liên kết mời; guest tham gia không cần tài khoản; ghế trống do bot lấp trước khi bắt đầu |

hai chế độ bot và tại chỗ **must not** có đồng hồ lượt. chế độ online có đồng hồ 20/30/60 giây (mặc định 30).

## 5. phạm vi tính năng

### 5.1 thiết lập phòng online

| thiết lập | lựa chọn | mặc định |
| --- | --- | --- |
| số người chơi | 2, 3, 4 | 4 |
| ghế chưa có người thật | bot (bắt buộc lấp trước khi bắt đầu) | bot |
| mức bot từng ghế | `casual`, `smart` | `casual` |
| xúc xắc | 1 hoặc 2 | 2 |
| thời gian mỗi lượt | 20, 30, 60 giây | 30 giây |
| người đi trước | ngẫu nhiên hoặc chủ phòng chỉ định | ngẫu nhiên |

quy tắc:

- không tồn tại ghế trống trong ván đang chơi.
- ván bắt đầu được khi có ít nhất một người thật sẵn sàng và mọi ghế đã có người thật hoặc bot.
- chủ phòng chỉ bắt đầu khi **mọi** người thật đã bấm sẵn sàng; ghế bot không cần sẵn sàng.
- chủ phòng chỉ xoá phòng khi ván chưa bắt đầu; trong ván chỉ có thể rời như người khác.
- phòng chờ tồn tại tối đa 10 phút kể từ lúc tạo nếu ván chưa bắt đầu; hết hạn thì phòng bị xoá và người trong phòng được báo.
- tạo phòng riêng và tham gia bằng mã hoặc liên kết mời. mã phòng gồm 6 ký tự lấy từ bộ 32 ký tự không dễ nhầm (bỏ `0/o/1/i`).
- chủ phòng chọn luật, số người chơi, gán ghế và mức bot. người tham gia xem thiết lập trước khi sẵn sàng.

### 5.2 bàn cờ, quân và tùy biến

- bàn cờ 3d tương tác, có nút **khoá camera** đưa camera về góc mặc định và chặn xoay/zoom.
- bộ sưu tập 3d 12 linh vật con giáp; mỗi người chọn một con giáp làm đại diện ở hud, phòng chờ và bảng xếp hạng. con giáp **must not** đổi màu ghế, luật hay xác suất.
- trong mọi chế độ, hai ghế **must not** chọn trùng con giáp: ai chọn trước giữ (adr-0039). `classic` là skin mặc định, không phải con giáp, nên nhiều ghế dùng được.
- quân trên bàn dùng skin quân (mặc định: quân ngựa).
- animation quân cờ, hoạt ảnh tung xúc xắc, di chuyển, chuyển lượt và chiến thắng; âm thanh bật/tắt riêng.
- skin quân, xúc xắc, chủ đề bàn cờ; vật phẩm trang trí mở qua nhiệm vụ/thành tích, không ảnh hưởng luật.
- biểu tượng người chơi **must** phân biệt bằng cả màu và hình dạng.

### 5.3 trải nghiệm trận

- hướng dẫn nhập môn, luật trong game, chỉ dẫn nước đi hợp lệ.
- tắt được âm thanh, hoạt ảnh, chuyển cảnh, hiệu ứng chiến thắng.
- replay chỉ cho ván online, dựng từ event log đã xác thực.
- thống kê, lịch sử trận, hồ sơ, thành tích, bảng xếp hạng.
- trạng thái kết nối hiển thị rõ: `connecting`, `connected`, `reconnecting`, `disconnected`.

| trạng thái | ý nghĩa |
| --- | --- |
| `connecting` | đang mở kết nối lần đầu |
| `connected` | đang nhận trạng thái trận từ server |
| `reconnecting` | kết nối bị gián đoạn, client đang tự thử lại |
| `disconnected` | client không còn tự thử lại. trạng thái này chỉ nói về kết nối của client, không nói gì về ghế của người chơi |

> lưu ý: `disconnected` ở bảng trên là trạng thái kết nối của client. nó khác với `humanstatus = disconnected`, là trạng thái ghế do server đặt khi không nhận được khung hợp lệ nào trong 45 giây.

- cho phép quay lại trận bằng resume token trong thời gian giữ chỗ được cấu hình.
- hỗ trợ emoji, reactions và chat trong phòng. chat có nút báo cáo ngay từ bản phát hành đầu.
- xử lý người mất kết nối, hết thời gian chờ, thoát phòng và bỏ trận theo quy tắc công bố trước trận.

## 6. guest, tài khoản và dữ liệu

"không bắt buộc đăng ký" nghĩa là đăng ký không phải điều kiện để chơi; **không** có nghĩa mọi dữ liệu guest được bảo toàn.

| hạng mục | guest | tài khoản liên kết |
| --- | --- | --- |
| chơi bot và local | có | có |
| tạo/tham gia phòng riêng | có | có |
| tên hiển thị và biểu tượng tạm | có | có |
| lưu cài đặt trên thiết bị | có (trình duyệt) | có thể đồng bộ |
| khôi phục trận online | bằng resume token | bằng resume token, có thể sau đăng nhập |
| đồng bộ giữa thiết bị | không | có |
| lịch sử/thành tích dài hạn | tạm thời, giới hạn | có |
| bảng xếp hạng công khai | không tính điểm | có, theo điều kiện chống gian lận |

### 6.1 guest id và mất dữ liệu

- client tự sinh guest id (uuid v4) lần đầu, lưu trong trình duyệt và gửi trong `hello` (`guestid`), cho cả ba chế độ.
- server dùng guest id cho giới hạn tốc độ và gắn lịch sử cục bộ; **không bao giờ** coi guest id là bằng chứng sở hữu ghế. việc đó chỉ do **resume token**.
- phòng online: server cấp **resume token** cho ghế, không cấp guest id.
- resume token lưu riêng trong trình duyệt, **must not** xuất hiện trong url công khai hoặc chat.
- trận đang diễn ra lưu phía server; guest quay lại được nếu còn resume token và ván chưa kết thúc.
- cài đặt, vật phẩm, lịch sử 30 ván gần nhất và thành tích lưu trên thiết bị sẽ mất khi xoá dữ liệu trang, dùng chế độ ẩn danh hoặc đổi thiết bị.
- game **must** hiển thị màn hình "dữ liệu khách" ở lần chơi đầu và trong cài đặt, kèm nút liên kết tài khoản.

### 6.2 liên kết tài khoản

- tuỳ chọn, chỉ thực hiện được từ thiết bị đang giữ dữ liệu guest.
- cài đặt: ghi đè bằng cài đặt trên thiết bị.
- vật phẩm: hợp nhất theo tập hợp lớn hơn.
- lịch sử guest: nối vào lịch sử tài khoản.
- thành tích: lấy theo tiến độ cao hơn.
- nếu resume token còn hiệu lực, ghế trong ván đang chơi được gắn vào tài khoản.

### 6.3 bảng xếp hạng

- chỉ tài khoản liên kết mới xuất hiện trên bảng xếp hạng chính thức.
- bảng công khai chỉ hiển thị tài khoản có tối thiểu 10 ván đủ điều kiện ([adr-0008](adr/ADR-0008-leaderboard-scoring.md)); bảng có thể trống cho tới khi có đủ ván xếp hạng thật.
- chỉ trận online do server quản lý mới được ghi điểm.
- guest xem thống kê cá nhân trên thiết bị nhưng không cộng thứ hạng toàn cục.
- không cho tự khai báo kết quả; server kiểm tra lượt, xúc xắc, nước đi.

điều kiện một ván được tính điểm:

1. ván do server quản lý.
2. có ít nhất hai ghế người thật.
3. mọi người chơi thật đã đăng nhập trước khi ván bắt đầu.
4. ván không bỏ dở (không phải mọi ghế người thật đều `forfeited`).
5. ván không kết thúc hoà ở trần lượt (`turn_cap` có đồng hạng đầu bảng, `winner = null`). Theo [adr-0041](adr/ADR-0041-turn-cap-2000-winner-by-standings.md), ván chạm trần mà xác định được ghế dẫn đầu thắng vẫn đủ điều kiện tính điểm.
6. ván không kết thúc do ghế đã forfeited về đích trước (`forfeited_seat_finished`).

ghế trống do bot lấp **không** loại ván; bot không bao giờ được tính là người thật.

ván có ghế đang bị bot tiếp quản **vẫn tính điểm**. ghế `forfeited` xếp cuối nên bỏ ván không tránh được mất điểm.

điểm xếp hạng tính theo thứ hạng trong ván, không dùng elo: xem [adr-0008](adr/ADR-0008-leaderboard-scoring.md). `progresspoints` chỉ dùng để phá đồng hạng trong một ván, không phải đơn vị điểm của bảng xếp hạng.

## 7. quality goals

| chỉ số | định nghĩa | mục tiêu |
| --- | --- | --- |
| vào chơi | từ mở trang đến nước đi đầu tiên trong chế độ bot | ≤ 3 s trên 4g (p75) |
| offline | ván bot/local chạy được sau lần tải đầu, không mạng | 100% |
| reconnect success | % phiên mất mạng < 60s khôi phục được | ≥ 99% |
| độ trễ sự kiện | server → client, mạng bình thường | ≤ 300 ms p95 |
| khung hình | thiết bị tầm trung, đầy đủ hiệu ứng / khoá camera | ≥ 30 / ≥ 60 fps |
| ổn định | phiên không có lỗi nghiêm trọng | ≥ 99.5% |
| phòng đồng thời | trên gói miễn phí | 100 |
| bundle | shell / 3d tải trễ | ≤ 300 kb / ≤ 400 kb JS gzip |

## 8. scope

trong phạm vi: ba chế độ chơi (mục chế độ chơi), phạm vi tính năng (mục phạm vi tính năng), guest và tài khoản liên kết (mục guest, tài khoản và dữ liệu), và 28 acceptance criteria ở dưới.

### 8.1 ngoài phạm vi

các mục sau **must not** được thiết kế, dựng hay đưa vào lịch phát hành:

- ghép trận công khai (matchmaking) và danh sách phòng công khai.
- danh sách bạn bè và mời bạn trong game.
- giải đấu, tiền thật, vật phẩm trả phí, quảng cáo.
- chat thoại, video, gửi tệp, gửi hình ảnh.
- ứng dụng native ios/android.
- nhiều hơn 4 người chơi.
- bảng xếp hạng theo mùa và huy hiệu theo mùa.
- quyền quản trị phòng ngoài chủ phòng.
- lưu trữ và replay cho ván bot và ván tại chỗ.
- ngôn ngữ ngoài tiếng việt, tiếng anh, tiếng nga.

## 9. roadmap

| release | nội dung | điều kiện hoàn thành |
| --- | --- | --- |
| v1.0 | đấu với bot, chơi tại chỗ, ba ngôn ngữ, pwa offline, cảnh 3d và khoá camera | ac-01, ac-02, ac-05, ac-06, ac-07, ac-08 đến ac-18, ac-29, ac-30 |
| v1.1 | phòng online riêng 2–4 người, mã/liên kết, bot lấp ghế, resume token, reconnect, chat và báo cáo; event log ván online được lưu ở D1 30 ngày | ac-03, ac-19 đến ac-26 |
| v1.2 | tài khoản liên kết, đồng bộ thiết bị, bảng xếp hạng, lịch sử và thành tích dài hạn, replay online | ac-04, ac-27 (adr-0042) |

phân bổ release ở bảng trên đã chốt theo `q-006` (answered) ở `61` và cả 19 tài liệu đã `approved`.

## yêu cầu

| id | yêu cầu | ưu tiên |
| --- | --- | --- |
| req-prod-001 | onboarding ≤ 3 bước, không bắt buộc đăng ký | must |
| req-prod-002 | guest id cục bộ là uuid v4, lưu trong trình duyệt | must |
| req-prod-003 | phòng online cấp resume token cho ghế; guest id do client sinh, server không coi là bằng chứng sở hữu | must |
| req-prod-004 | liên kết tài khoản theo quy tắc hợp nhất | must |
| req-prod-005 | hỗ trợ vi/en/ru qua module i18n nội bộ `src/i18n` (không thư viện i18n ngoài, theo adr-0001/adr-0049), không hard-code chuỗi | must |
| req-prod-006 | mobile-first: 44 px, 16 px, wcag 2.1 aa | must |
| req-prod-007 | hướng dẫn nhập môn và luật trong game | must |
| req-prod-008 | cài đặt âm thanh/hiệu ứng/camera được lưu và áp dụng ngay | must |
| req-prod-009 | màn hình "dữ liệu khách" ở lần chơi đầu và trong cài đặt | must |
| req-prod-010 | một ván 2–4 người; ghế chưa có người thật được bot lấp trước khi ván bắt đầu, kể cả ván online | must |
| req-prod-011 | người chơi có thể tạo phòng riêng và chia sẻ bằng link/mã 6 ký tự | must |

các yêu cầu miền khác được trích dẫn trong acceptance criteria nhưng sống ở tài liệu miền của chúng: `req-rule-*` và `req-dice-*` ở 10, `req-seat-*` và `req-proto-*` ở 30 và 31, `req-eng-*` ở 11, `req-cli-*` ở 21 và 22, `req-ops-*` ở 41.

## acceptance criteria

| ac | tiêu chí đo được | req | test |
| --- | --- | --- | --- |
| ac-01 | chơi được ván bot ngay, không tạo tài khoản | req-prod-001 | test-e2e-001 |
| ac-02 | guest id là uuid v4, lưu cục bộ, không gửi lên server ở chế độ bot/local | req-prod-002 | test-unit-001 |
| ac-03 | phòng online cấp resume token; guest id do client sinh và gửi trong `hello`; token không xuất hiện trong url/chat | req-prod-003 | test-sec-004 |
| ac-04 | liên kết tài khoản hợp nhất đúng cài đặt/vật phẩm/lịch sử/thành tích | req-prod-004 | test-unit-002 |
| ac-05 | toàn bộ ui chuyển vi/en/ru không tràn layout ở 5 khung hình quy định | req-prod-005 | test-i18n-001 |
| ac-06 | mọi vùng chạm ≥ 44 × 44 px, tất cả text ui đạt wcag 2.1 aa tương phản ≥ 4.5:1 | req-prod-006 | test-a11y-001 |
| ac-07 | khoá camera đưa về góc mặc định và chặn xoay/zoom | req-cli-003 | test-e2e-006 |
| ac-08 | bàn cờ có đúng 52 ô, mỗi ô tối đa một quân | req-rule-001 | test-prop-001 |
| ac-09 | ô xuất phát/cửa của ghế k (k = 0–3) đúng `13k` và `(13k+51) mod 52` | req-rule-002 | test-unit-010 |
| ac-10 | xuất quân bằng 1 hoặc 6 ở chế độ một xúc xắc; không xuất được khi ô xuất phát có quân mình | req-rule-005 | test-unit-011 |
| ac-11 | không nước đi nào đi xuyên qua quân khác | req-rule-008 | test-unit-012 |
| ac-12 | đáp xuống quân đối thủ bắt quân về chuồng, mất toàn bộ tiến độ | req-rule-010 | test-unit-011 |
| ac-13 | quân chỉ vào đường đích khi đứng đúng ô cửa và ở lần tung sau | req-rule-012 | test-unit-013 |
| ac-14 | nấc đích được giao theo thứ tự 6, 5, 4, 3 khi quân lần đầu vào đường đích | req-rule-013 | test-unit-014 |
| ac-15 | không quân nào vượt quân khác trong đường đích | req-rule-014 | test-prop-003 |
| ac-16 | thắng khi cả 4 quân hoàn tất đúng nấc được giao | req-rule-016 | test-unit-015 |
| ac-17 | ván kết thúc ở 2000 lượt gốc, ghế dẫn đầu xếp hạng thắng, xếp hạng theo nhóm a/b | req-rule-017 | test-unit-016 |
| ac-18 | ghế `forfeited` luôn xếp sau ghế người thật chưa forfeit | req-rule-018 | test-unit-017 |
| ac-19 | xúc xắc do server sinh; kết quả đã xác nhận ghi trong event log; seed không công bố | req-dice-001 | test-prop-004 |
| ac-20 | chế độ 2 xúc xắc: chỉ chấp nhận nước đi thuộc chuỗi dùng số viên cực đại | req-dice-008 | test-unit-020 |
| ac-21 | không vào đường đích trong cùng phiên tung sau khi tới cửa | req-dice-010 | test-unit-021 |
| ac-22 | lệnh mang `controllerepoch` cũ bị từ chối | req-seat-002 | test-proto-005 |
| ac-23 | server không nhận khung hợp lệ nào trong 45 s → `humanstatus = disconnected`; sau 60 s giữ chỗ không có resume hợp lệ → bot tiếp quản (`controller = bot`, `botreason = disconnect`) | req-seat-004 | test-e2e-008 |
| ac-24 | `take_control` trả quyền từ lần tung kế tiếp, sau khi bot hoàn tất lượt | req-seat-007 | test-e2e-009 |
| ac-25 | reconnect bằng resume token nhận snapshot khớp trạng thái server | req-proto-007 | test-proto-006 |
| ac-26 | thiếu `seq` thì client yêu cầu snapshot, không bỏ qua | req-proto-005 | test-proto-007 |
| ac-27 | replay online dựng lại đúng `matchended` (reason, `humanwinnerseat`, `leaderboardeligible`, `placement`, `progresspoints`) — **v1.2 theo adr-0042** | req-eng-006, req-be-004 | test-e2e-013 (v1.2) |
| ac-28 | shell ≤ 300 kb JS gzip, 3d tải trễ ≤ 400 kb JS gzip, mỗi mô hình ≤ 150 kb | req-ops-008 | test-perf-002 |
| ac-29 | mọi ô vòng ngoài, kể cả ô xuất phát và ô cửa của mọi ghế, đều có thể bị bắt; không có ô an toàn | req-rule-019 | test-unit-022 |
| ac-30 | kết quả dùng để xuất quân không di chuyển quân vừa ra bàn trong cùng lần tung | req-rule-020 | test-unit-019 |
| ac-31 | ván online kết thúc hiển thị đúng bảng hạng server gửi trong `matchended` (hạng, đồng hạng, bỏ cuộc, bot bị loại) và không có nút chơi lại | req-proto-016, req-seat-011 | test-e2e-031 |
| ac-32 | thiếu WebGL2 hoặc mất drawing context giữa ván thì vẫn tung xúc xắc và đi quân trên bàn 2d thay thế, kèm nút thử lại 3d | req-cli-018 | test-e2e-032 |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | điền bản đặc tả đầy đủ: tầm nhìn, nguyên tắc, persona, chế độ, phạm vi tính năng, guest và tài khoản, quality goals, 11 yêu cầu, 28 acceptance criteria, ngoài phạm vi | openhands |
| 2026-12-20 | thêm ac-29, ac-30 cho req-rule-019 và req-rule-020; trỏ cách tính điểm xếp hạng về adr-0008 | openhands |
| 2026-12-20 | ac-27 trích thêm `req-be-004` cho việc chép replay sang d1 | openhands |
| 2026-12-20 | đánh số mục để các tham chiếu `01 §N` trong bộ tài liệu phân giải được | openhands |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | dời `ac-27` / replay online sang v1.2 theo adr-0042; v1.1 chỉ giữ archive event log 30 ngày ở D1 | diaryofagianna |
| 2026-12-22 | đồng bộ số ván lịch sử local với hiện trạng v1.2.0 (`MAX_HISTORY` = 30) | diaryofagianna |
| 2026-12-22 | mặc định hai xúc xắc theo [adr-0047](adr/ADR-0047-default-two-dice.md) | diaryofagianna |
| 2026-12-22 | thiết lập đấu bot cho chọn ghế/màu của người chơi; bot lấp các ghế hoạt động còn lại | diaryofagianna |
| 2026-12-22 | ghi ngưỡng hiển thị 10 ván đủ điều kiện của bảng xếp hạng công khai ở §6.3 (adr-0008) | diaryofagianna |
| 2026-12-24 | ghi rõ ngân sách bundle `ac-28` và bảng mục tiêu là JS gzip (300/400 kb) cho khớp `check:bundles` | diaryofagianna |
| 2026-12-24 | thêm ac-31 (màn kết quả online vẽ theo `matchended.standings`, không chơi lại) và ac-32 (bàn 2d vẫn tung và đi được khi thiếu WebGL2 hoặc mất drawing context) | diaryofagianna |
| 2026-12-25 | dọn id ma khỏi bảng acceptance criteria: 6 ô hạ xuống `dự kiến:` (`prop-001`, `unit-010`, `prop-003`, `unit-015`, `unit-022`, `unit-019`), `ac-11` repoint sang `test-unit-012` và `ac-12` sang `test-unit-011` theo đúng tag `ac` trong tên test; bảng này nay nằm trong phạm vi `npm run check:trace:audit` | diaryofagianna |
| 2026-12-28 | DIA-187: cấp test thật cho 6 AC còn `dự kiến:` — ac-08 → `test-prop-001`, ac-09 → `test-unit-010`, ac-15 → `test-prop-003`, ac-16 → `test-unit-015`, ac-29 → `test-unit-022`, ac-30 → `test-unit-019`; bảng AC không còn placeholder | diaryofagianna |
| 2026-12-25 | DIA-82 (adr-0049): `req-prod-005` sửa từ thư viện i18n ngoài ban đầu sang module nội bộ `src/i18n` đang triển khai và đã có test-i18n-001/unit-071; đồng bộ adr liên quan | diaryofagianna |
