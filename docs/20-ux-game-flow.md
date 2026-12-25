# 20 · ux & game flow

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 01, 03 | adr-0045, adr-0046 | 2026-12-23 |

> mục đích: mô tả người chơi đi qua sản phẩm thế nào, trên điện thoại trước tiên.
> ngoài phạm vi: cấu trúc code (xem 21) và cảnh 3d (xem 22).

yêu cầu miền `req-cli-*` về bố cục, đa ngôn ngữ và tiếp cận phát biểu ở đây; kiến trúc và trạng thái ở 21; camera và cảnh 3d ở 22.

## luồng màn hình

| màn hình | mục đích | vào từ | ra tới | chế độ |
| --- | --- | --- | --- | --- |
| trang chủ | chơi ngay, xem thành tích trên thiết bị | lần mở đầu tiên | chọn chế độ | tất cả |
| chọn chế độ | chọn bot, tại chỗ hay phòng online | trang chủ | thiết lập ván, tạo hoặc vào phòng | tất cả |
| thiết lập ván | số người, số xúc xắc, mức bot, màu ghế của bạn, con giáp | chọn chế độ | bàn cờ | bot, local |
| tạo hoặc vào phòng | nhập mã 6 ký tự, chọn ghế, sẵn sàng | chọn chế độ | bàn cờ | online (v1.1) |
| bàn cờ | chơi, xem hud, chat | thiết lập ván, tạo hoặc vào phòng | kết quả | tất cả |
| kết quả | hạng, điểm tiến độ, chơi lại, chia sẻ | bàn cờ | trang chủ, bàn cờ | bot, local |
| kết quả online | bảng hạng đúng theo `matchended` (hạng, đồng hạng, bỏ cuộc, bot bị loại), điểm tiến độ, chia sẻ, xem lại ván; không có chơi lại vì phòng đã `finished` | bàn cờ | trang chủ | online (v1.1) |

ba chế độ và phạm vi từng chế độ ở 01 §4. ván tại chỗ chuyển lượt trên cùng một thiết bị, không có màn hình chờ.

## luồng một lượt

| bước | người chơi thấy | người chơi bấm |
| --- | --- | --- |
| 1 | hud sáng lên, đồng hồ chạy (chỉ online), nút xúc xắc bật | nút xúc xắc, hoặc phím `r` |
| 2 | xúc xắc lăn 0,34 s (cả ván online, adr-0046), mặt kết quả hiện | — |
| 3 | quân hợp lệ là đích chạm (trên bàn không vẽ vòng đích nào khi quân chỉ có một đích) | chạm quân: nếu quân có đúng một đích thì đi ngay, không xác nhận |
| 3b | quân có từ hai đích trở lên (chế độ hai xúc xắc, ví dụ tổng hoặc một viên): thanh xúc xắc đổi lời nhắc "chạm ô đích để đi", các vòng sáng dưới ô đích hiện ra | chạm ô đích (vòng sáng) để đi; chạm lại quân hoặc `esc` để bỏ chọn |
| 4 | quân đi 220 ms mỗi ô; bắt quân và hoàn tất có hiệu ứng riêng | — |
| 5 | còn viên dùng được thì về bước 3; có lượt thưởng thì về bước 1 | — |
| 6 | chuyển lượt 250 ms | — |

- không có nước hợp lệ: hud báo "không đi được", lượt tự kết thúc, không cần bấm gì.
- chỉ nước hợp lệ được đánh dấu trực tiếp trên bàn 3d, không hiển thị hàng nút gợi ý/hướng dẫn nước đi phía trên thanh xúc xắc; người chơi chạm trực tiếp quân/ô đích trên bàn (hoặc dùng phím `1`–`4` / `enter`), và nếu state lệch thì hiện lý do từ engine.
- một chạm là đủ: mỗi quân được gom theo ô đích; quân có đúng một đích đi ngay khi chạm quân. Quân có nhiều đích thì chạm quân để chọn, các đích hiện thành vòng sáng và chạm vòng nào thì đi tới đó; không còn bảng "chọn cách đi theo xúc xắc" khi chạm trên bàn (adr-0045).
- bàn phím: `1`–`4` chọn quân (một đích đi ngay, nhiều đích lần lượt chuyển vòng sáng), `enter` xác nhận vòng đang chọn.
- hết giờ (online): server tự tung và tự đi, hud hiện "tự động chơi" trên ghế đó.

## mobile-first

| thiết bị | viewport kiểm | thao tác chính | giới hạn |
| --- | --- | --- | --- |
| điện thoại dọc | 360×640, 390×844, 412×915 | chạm; vuốt một ngón để xoay bàn; pinch để zoom | hành động chính nằm trong vùng ngón cái dưới 65% chiều cao; hud không che bàn |
| điện thoại ngang | 844×390, 640×360 | như dọc | hud thành overlay hai bên; vẫn phải chơi được |
| máy tính | 1280×800 trở lên | chuột và phím tắt | bàn phím đầy đủ: `r`, `1`–`4`, `esc` |

- nút xúc xắc 64 × 64 px ở góc dưới phải; cài đặt cho đổi sang tay trái.
- tôn trọng `env(safe-area-inset-*)`.
- không hành động quan trọng nào chỉ dựa vào kéo thả.
- canvas toàn màn hình; hud trên và dưới; không dùng thanh cuộn.

## đa ngôn ngữ

| ngôn ngữ | font | ghi chú hiển thị |
| --- | --- | --- |
| tiếng việt | font subset có đủ dấu thanh | dấu thanh trong texture 3d phải dựng sẵn, không dựa vào font hệ thống |
| english | font subset latin | — |
| русский | font subset cyrillic | cyrillic trong cảnh 3d phải có glyph trong texture, không chỉ trong html |

- namespace: `common`, `lobby`, `setup`, `match`, `errors`, `a11y`, `rules`.
- không hard-code chuỗi; không nối chuỗi để tạo câu (trật tự từ khác nhau giữa ba ngôn ngữ).
- số, ngày, thời lượng theo `Intl`.
- tên con giáp dịch theo locale; `mascot id` (`ty`, `suu`, …) cố định, không dịch.
- fallback: `vi` → `en` → key.
- chữ trong cảnh 3d (tên ghế, nhãn) **must** kiểm bằng ảnh chụp cho cả ba ngôn ngữ; nếu font thiếu glyph thì dùng nhãn html thay vì vẽ trong texture.

## accessibility

| yêu cầu | cách đáp ứng | cách kiểm |
| --- | --- | --- |
| không chỉ dựa vào màu để phân biệt quân | mỗi ghế có màu và hình riêng: tròn, vuông, tam giác, thoi | ảnh chụp đen trắng vẫn phân biệt được |
| cỡ chữ và vùng chạm tối thiểu | chữ ≥ 16 px, vùng chạm ≥ 44 × 44 px, khoảng cách nút ≥ 8 px | axe và kiểm tay trên ba khung hình |
| tương phản | ≥ 4.5:1 cho chữ, ≥ 3:1 cho hình và viền | đo tương phản trong ci |
| screen reader | `aria-live` cho lượt, kết quả xúc xắc, bắt quân, kết quả ván | đọc thử bằng voiceover và talkback |
| bàn phím | `r` tung, `1`–`4` chọn quân, `esc` đóng modal, `tab` đúng thứ tự | chơi một ván không dùng chuột |
| giảm chuyển động | `prefers-reduced-motion` tắt particle, giảm 50% thời lượng, không zoom camera | bật cờ trong hệ điều hành rồi chơi |
| zoom 200% | không mất nội dung, không cắt nút | zoom trình duyệt 200% |
| ngôn ngữ | `lang` đúng theo i18n | kiểm trong devtools |

## trạng thái lỗi và offline

| tình huống | thông báo | hành động cho người chơi |
| --- | --- | --- |
| mất mạng khi đang chơi online | `reconnecting`, banner "đang kết nối lại" | chờ tự thử |
| thử lại thất bại quá 60 giây | `disconnected` | nút "vào lại trận", giải thích ghế được giữ 60 giây |
| ghế đã chuyển bot | nhãn "tự động chơi" trên ghế | nút "lấy lại quyền điều khiển" |
| ghế đã `forfeited` | màn hình kết quả, không có nút vào lại | chơi ván mới |
| phiên bản lệch | "phiên bản game đã thay đổi, vui lòng tải lại trang" | tải lại trang, không tự thử lại |
| chơi bot hoặc tại chỗ khi không có mạng | không báo lỗi | vẫn chơi bình thường từ cache |
| online khi không có mạng | "cần kết nối để chơi phòng online" | chuyển sang chơi bot |
| thiết bị không có webgl2 | bàn cờ 2d thay thế kèm dòng "máy không có webgl2" | tung và đi được trên bàn 2d, có nút thử lại 3d |
| mất drawing context giữa ván | bàn cờ 2d thay thế, cảnh 3d dựng lại khi bấm thử lại | vẫn chơi tiếp ván đang chạy, không phải tải lại trang |

mã lỗi và cách client phản ứng ở 30.

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-cli-008 | chữ ≥ 16 px, vùng chạm ≥ 44 × 44 px, tương phản 4.5:1 và 3:1 | test-a11y-001 |
| req-cli-009 | tôn trọng `prefers-reduced-motion`; âm thanh tắt mặc định trên mobile | dự kiến: a11y-003 |
| req-cli-010 | mỗi ghế phân biệt bằng cả màu và hình | dự kiến: a11y-004 |
| req-cli-011 | không hard-code chuỗi; đủ ba ngôn ngữ vi, en, ru | test-i18n-001 |
| req-cli-012 | bố cục đúng năm khung hình kiểm | test-i18n-002 |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | điền luồng màn hình, luồng một lượt, mobile-first, ba ngôn ngữ, accessibility, trạng thái lỗi và offline, năm yêu cầu | openhands |
| 2026-12-20 | thêm bước chọn cách đi khi hai xúc xắc cho phép nhiều cách | openhands |
| 2026-12-21 | bỏ hàng nút gợi ý nước đi (`Xuất quân` / `Đi N bước`) phía trên thanh xúc xắc; chỉ dẫn nước hợp lệ hiển thị trực tiếp trên bàn 3d | diaryofagianna |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | chạm quân có một đích đi ngay, không vẽ vòng đích; quân nhiều đích chọn bằng vòng sáng ô đích thay bảng chọn cách đi (adr-0045) | diaryofagianna |
| 2026-12-22 | bước 2 ghi rõ xúc xắc lăn cả ở ván online (adr-0046) | diaryofagianna |
| 2026-12-22 | sửa thời lượng xúc xắc lăn 700 ms → 0,34 s theo `diceModel.ts` (`animDuration`) | diaryofagianna |
| 2026-12-22 | thiết lập đấu bot có thêm chọn ghế/màu của người chơi | diaryofagianna |
| 2026-12-23 | HUD online nhận `connectionStatus`, nút `take_control`, sao chép link mời, đếm tin chat chưa đọc và nút báo cáo chat | diaryofagianna |
| 2026-12-23 | HUD online nhận `connectionStatus`, nút `take_control`, sao chép link mời, đếm tin chat chưa đọc và nút báo cáo chat | diaryofagianna |
| 2026-12-23 | lobby online: chọn ghế trống và đổi linh vật có hiệu lực; tạo phòng áp dụng chế độ xúc xắc đã chọn; nút sẵn sàng gửi linh vật thật thay vì `classic` | diaryofagianna |
| 2026-12-23 | bỏ ba asset boot không có trong repo (hết 404); không ép lowercase cho ô nhập và font mono (mã phòng); tăng tương phản hover đỏ và chữ đỏ đạt WCAG AA | diaryofagianna |
| 2026-12-23 | focus trap + hoàn trả focus cho các overlay (luật, thành tích, replay, tạm dừng, thắng, tài khoản, xuất linh vật, chọn linh vật, chọn xúc xắc); bảng chọn xúc xắc có `role=dialog` | diaryofagianna |
| 2026-12-24 | bổ sung focus trap/hoàn trả focus/Esc cho hướng dẫn cài PWA iOS (portal không làm đóng menu cha); giữ nguyên hoa-thường cho tên người chơi trong chat, thông báo lượt/thắng, thành tích, replay, hồ sơ và tên linh vật; tăng tương phản hover/nền đỏ và chip xanh ngọc đạt WCAG AA | diaryofagianna |
| 2026-12-24 | tách màn kết quả thành hai dòng (bot/local có chơi lại, online vẽ theo `matchended` và không có chơi lại); thiết bị thiếu webgl2 hoặc mất drawing context chuyển sang bàn 2d chơi tiếp thay vì màn cảnh báo | diaryofagianna |
| 2026-12-24 | tách màn kết quả cho online (theo `matchended`, không chơi lại) và ghi luồng bàn 2d khi thiếu webgl2/mất drawing context (`test-e2e-031`, `test-e2e-032`) | diaryofagianna |
| 2026-12-25 | `req-cli-009` và `req-cli-010` hạ `test-a11y-003`/`test-a11y-004` xuống `dự kiến:` vì chưa có test a11y nào mang hai id đó; bảng vào phạm vi `check:trace:audit` | diaryofagianna |
