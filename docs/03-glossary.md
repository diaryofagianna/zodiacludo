# 03 · glossary

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | — | — | 2026-12-21 |

> mục đích: một nghĩa duy nhất cho mỗi thuật ngữ, bằng ba ngôn ngữ.
> ngoài phạm vi: luật chơi đầy đủ (xem 10).

## thuật ngữ

| thuật ngữ (en) | tiếng việt | русский | định nghĩa | không nhầm với |
| --- | --- | --- | --- | --- |
| seat | ghế | место | ghế người chơi trong ván | room |
| piece | quân | фишка | một quân cờ; 4 quân mỗi người | seat |
| progress | tiến độ | прогресс | chỉ số tiến của quân: 0 = chuồng, 58 = về đích | track |
| track | vòng chính | круг | vòng chính 52 ô | home column |
| home column | đường đích | домашняя дорожка | 6 ô màu dẫn vào đích | track |
| surge | lượt thưởng | дополнительный бросок | lượt phụ do bonus: ra 6 ở một xúc xắc, bộ đôi hoặc cặp 1 và 6 ở hai xúc xắc | turn (base) |
| turn (base) | lượt gốc | ход | một lượt của một người chơi, tính từ lúc bắt đầu đến khi kết thúc, gồm mọi lần tung và lượt thưởng bên trong; engine đếm bằng `turncount` | roll |
| roll | lần tung | бросок | một lần gieo xúc xắc; số lần tung tối đa trong một lượt gốc do 10 quy định | turn (base) |
| rollid | mã phiên tung | идентификатор броска | định danh một phiên tung gồm `d1`, `d2`, viên đã dùng và chế độ sum/split; lệnh `move` phải kèm `rollid` hiện hành | roll |
| target | nấc đích | назначенная ступень финиша | nấc trong đường đích được giao cho một quân khi lần đầu vào đích, theo thứ tự 6, 5, 4, 3 | progress |
| turn cap | trần lượt | предел ходов | 2000 lượt gốc mỗi ván, tính tổng mọi ghế; chạm trần thì ván kết thúc với `reason = turn_cap` và ghế dẫn đầu xếp hạng thắng | roll |
| matchseed | hạt giống trận | зерно матча | seed của prng sinh xúc xắc cho một ván; cam kết công khai bằng hash trước khi ván bắt đầu | resume token |
| progresspoints | điểm tiến độ | очки продвижения | tổng điểm của các quân chưa hoàn tất: chuồng 0, vòng ngoài `o+1`, đường đích `52+s`; dùng để phá đồng hạng | progress |
| rank, tiedrank | thứ hạng, hạng đồng | место, общее место | `rank` là thứ hạng cạnh tranh; `tiedrank` dùng cùng giá trị cho các ghế đồng hạng; `native-bot` nhận `null` | placement |
| round | vòng | раунд | một vòng qua tất cả người chơi còn trong ván | turn (base) |
| room | phòng | комната | đơn vị chứa người chơi và ván online, vào bằng mã phòng | session |
| session | phiên | сессия | khoảng sống của một người chơi trong room, từ join đến khi rời hoặc bị bot thay | room |
| bonus | thưởng | бонус | điều kiện và hiệu lực do 10 quy định | surge |
| snapshot | ảnh chụp state | снимок состояния | ảnh chụp toàn bộ state tại một `seq` | resync |
| resync | đồng bộ lại | пересинхронизация | quá trình client lấy lại state sau khi phát hiện lệch `seq` | snapshot |
| seq | số thứ tự sự kiện | номер события | số thứ tự tăng dần của sự kiện do server phát; client dùng để phát hiện thiếu sự kiện | `controllerepoch` |
| resume token | mã quay lại | токен возврата | mã bí mật server cấp cho một ghế trong một ván, dùng để quay lại ván sau khi mất kết nối | guest id |
| guest id | mã khách | идентификатор гостя | uuid v4 do client sinh và lưu trong trình duyệt; không phải bằng chứng sở hữu ghế | resume token |
| seattype | loại ghế | тип места | loại ghế: người thật hoặc `native-bot` | controller |
| controller | bên điều khiển | управляющий | bên đang điều khiển ghế: người chơi hoặc bot; do server quyết định | seattype |
| humanstatus | trạng thái người thật | статус игрока | trạng thái của người thật ở ghế, ví dụ `disconnected`, `forfeited`; do server quyết định | controller |
| botreason | lý do bot | причина бота | lý do bot điều khiển ghế, ví dụ `disconnect`, hết giờ, người chơi rời; do server quyết định | humanstatus |
| native-bot | bot cấu hình | встроенный бот | ghế bot gán từ thiết lập phòng để lấp ghế chưa có người thật; khác ghế người thật bị bot tiếp quản; ván có ghế này không tính điểm xếp hạng | controller = bot |
| forfeited | bỏ trận | покинул матч | giá trị của `humanstatus`: người chơi thật đã bỏ trận; ghế không lấy lại được quyền điều khiển và xếp sau mọi ghế người thật chưa forfeit | disconnected |
| controllerepoch | phiên điều khiển | эпоха управления | giá trị server giữ cho từng ghế, đổi khi quyền điều khiển đổi tay giữa người và bot; lệnh `roll`, `move`, `takecontrol` phải kèm giá trị hiện hành, giá trị cũ bị từ chối | seq |
| disconnected (connection) | mất kết nối (client) | отключён | trạng thái kết nối của client: không còn tự thử lại; không nói gì về ghế của người chơi | `humanstatus = disconnected` |
| ranking (trong ván) | xếp hạng trong ván | рейтинг в матче | thứ tự ghế khi ván kết thúc | leaderboard |
| leaderboard | bảng xếp hạng | таблица лидеров | bảng xếp hạng toàn cục, chỉ cho tài khoản liên kết | ranking (trong ván) |
| ranking group | nhóm a/b | группа а или б | phân loại ghế người thật khi ván kết thúc: a = còn hợp lệ, b = `forfeited`, excluded = `native-bot`; thứ tự trong nhóm do 10 quy định | placement |
| placement | thứ hạng ghế | место | vị trí của ghế trong ván; đồng hạng dùng kiểu cạnh tranh 1, 1, 3 | ranking group |
| leaderboardeligible | đủ điều kiện tính điểm | допуск к рейтингу | cờ cấp trận, tách khỏi `rankinggroup` và `placement` cấp ghế; điều kiện ở 01 | ranking group |
| zodiacid | con giáp | идентификатор знака | một trong 12 linh vật dùng làm đại diện người chơi; chỉ là hiển thị, không ảnh hưởng luật | piece |
| layout viewports | 5 khung hình quy định | пять контрольных размеров | 5 kích thước viewport dùng kiểm layout i18n: 360×640, 390×844, 412×915, 640×360, 844×390 | màn hình game |

quy tắc: mỗi thuật ngữ có đúng một dòng; định nghĩa ở đây là chuẩn, tài liệu khác dùng lại không định nghĩa lại. thuật ngữ có giá trị liệt kê (`seattype`, `controller`, `humanstatus`, `botreason`) chỉ liệt kê giá trị ở đây khi giá trị đó là từ vựng; hành vi chuyển giá trị thuộc 31.
| board | bàn cờ | доска | mặt bàn 15×15 chứa vòng chính và bốn đường đích | track |
| stable | chuồng | загон | khu vực 4 quân đứng trước khi xuất quân | home column |
| start square | ô xuất phát | стартовая клетка | ô đầu tiên của ghế trên vòng chính, `13k` | gate square |
| gate square | ô cửa | клетка входа | ô cuối cùng của ghế trên vòng chính, `13k + 51`, nơi rẽ vào đường đích | start square |
| step | nấc | ступень | một ô trong đường đích, đánh số 1 đến 6 | track |
| bring out | xuất quân | вывести фишку | đưa một quân từ chuồng ra ô xuất phát | deploy |
| bonus roll | lượt thưởng | дополнительный бросок | lần tung thêm sau khi ra 6 (một xúc xắc) hoặc bộ đôi, cặp 1 và 6 (hai xúc xắc) | surge |
| capture | ăn quân | съесть фишку | đưa quân đối thủ về chuồng khi đáp đúng ô của nó | blocking |
| blocking | chặn đường | блокировка | quân đứng trên đường đi khiến nước đi không hợp lệ | capture |
| double | bộ đôi | дубль | hai xúc xắc ra cùng số; điều kiện của lượt thưởng ở chế độ hai xúc xắc | one-six pair |
| one-six pair | cặp 1 và 6 | пара один-шесть | một viên 1 và một viên 6; điều kiện của lượt thưởng | double |
| roll session | phiên tung | серия броска | một lần tung và mọi nước đi sinh ra từ nó, gồm cả phần dùng tách | roll |
| assigned target step | nấc đích được giao | назначенная ступень финиша | nấc trong đường đích mà quân phải dừng đúng, giao theo thứ tự 6, 5, 4, 3 | target |
| temporary stop | dừng tạm | временная остановка | trạng thái quân trong đường đích nhưng chưa tới nấc đích | completed |
| completed | hoàn tất | завершена | quân đã dừng đúng nấc đích và bị khoá | temporary stop |
| take control | lấy lại quyền điều khiển | вернуть управление | hành động của người chơi khi bot đang điều khiển ghế của mình | controller |
| host | chủ phòng | хост | người tạo phòng, chọn thiết lập và bắt đầu ván | seat |
| lobby | phòng chờ | лобби | trạng thái phòng trước khi ván bắt đầu | room |
| room code | mã phòng | код комнаты | chuỗi 6 ký tự dùng để vào phòng | room |
| lock camera | khoá camera | блокировка камеры | đưa camera về góc mặc định và chặn xoay, zoom | camera |

## 12 linh vật

| stt | tên việt | tên anh | tên nga | mascot id |
| --- | --- | --- | --- | --- |
| 1 | Tý (chuột) | rat | крыса | `ty` |
| 2 | Sửu (trâu) | buffalo | буйвол | `suu` |
| 3 | Dần (hổ) | tiger | тигр | `dan` |
| 4 | Mão (mèo) | cat | кошка | `mao` |
| 5 | Thìn (rồng) | dragon | дракон | `thin` |
| 6 | Tỵ (rắn) | snake | змея | `ty_snake` |
| 7 | Ngọ (ngựa) | horse | лошадь | `ngo` |
| 8 | Mùi (dê) | goat | коза | `mui` |
| 9 | Thân (khỉ) | monkey | обезьяна | `than` |
| 10 | Dậu (gà) | rooster | петух | `dau` |
| 11 | Tuất (chó) | dog | собака | `tuat` |
| 12 | Hợi (lợn) | pig | свинья | `hoi` |

tên chốt ở đây và dùng lại ở 22. `mascot id` là tên file module ở 22 và là giá trị `zodiacid` trong state. con giáp thứ sáu là Tỵ nên id là `ty_snake`, vì `ty` đã là Tý. bộ 12 con theo tiếng việt dùng trâu và mèo, không dùng bò và thỏ.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | điền thuật ngữ từ bản đặc tả 01: ghế, quân, tiến độ, lượt gốc, seat/controller/humanstatus/botreason, resume token, seq, snapshot, nhóm a/b | openhands |
| 2026-12-20 | thêm thuật ngữ từ 10: `rollid`, nấc đích, trần lượt, `matchseed`, `progresspoints`, `rank`/`tiedrank` | openhands |
| 2026-12-20 | chốt tên 12 con giáp và `mascot id` theo 12 module linh vật, đóng q-002 | openhands |
| 2026-12-20 | điền tiếng nga cho 12 thuật ngữ và thêm 20 thuật ngữ từ đặc tả client (board, stable, gate, step, capture, blocking, double, roll session, host, lobby, lock camera…) | openhands |
| 2026-12-21 | sửa định nghĩa `surge` và `bonus roll` theo adr-0040: bỏ thưởng do bắt quân và về đích, thêm ra 6 ở một xúc xắc | diaryofagianna |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
