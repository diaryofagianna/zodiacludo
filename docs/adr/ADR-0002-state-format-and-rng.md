# ADR-0002 · định dạng state và cách sinh rng

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

cùng một state ván phải đi qua bốn nơi: bộ nhớ client khi chơi local, localstorage khi tải lại trang, message qua websocket khi chơi online, và bản lưu trong d1 khi archive (v1.2). cộng thêm: xúc xắc quyết định thắng thua nên nguồn ngẫu nhiên vừa phải tất định để replay, vừa phải không đoán được khi chơi online.

ràng buộc:

- đọc được bằng mắt khi debug, vì đội nhỏ và không có công cụ chuyên dụng.
- có số version để dựng lại ván cũ sau khi luật đổi.
- kiểm tra được hình dạng dữ liệu ở biên: message từ mạng, dữ liệu cũ trong localstorage.
- cùng seed phải cho cùng dãy xúc xắc trên mọi trình duyệt và trên server.
- engine là hàm thuần, không đọc `Math.random`, không đọc đồng hồ hệ thống.

ràng buộc liên quan: 11 (engine), 12 (bot lặp lại được), 30 (snapshot), 33 (archive), 40 (fair play), 50 (test tất định).

## quyết định

chưa chốt. đề xuất hai phần:

- state: json + trường `version` + schema kiểm tra ở mọi biên (localstorage, message, d1). schema sống trong package engine, không ở ui.
- rng: prng 32-bit tự viết trong engine, seed tiêm từ ngoài; seed sinh bằng `crypto.getRandomValues` ở nơi có quyền quyết định (server ở v1.1, client ở chế độ bot và local). mỗi lần gieo ghi seed và roll index vào event, không ghi cả dãy số.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| json + version + schema kiểm tra | đọc được, dễ migration, kiểm tra ở biên | dung lượng lớn hơn nhị phân |
| json, chỉ có version, không schema | đơn giản nhất | lỗi hình dạng chỉ lộ lúc chạy |
| messagepack hoặc cbor | nhỏ, nhanh | khó debug, thêm thư viện |
| `math.random()` cho xúc xắc | có sẵn | không seed được, không replay được |
| prng 32-bit tự viết, seed tiêm từ ngoài | tất định, chạy giống nhau mọi nơi | tự viết và tự kiểm thử |
| `crypto.getRandomValues` cho từng lần gieo | không đoán được | không replay được, chỉ dùng được phía server |

## hệ quả

- 11 mô tả điểm tiêm rng, hàm migration và quy tắc từ chối version lạ.
- 12 dựa vào cùng prng để bot lặp lại được theo seed.
- 30 dùng cùng định dạng cho snapshot, không định nghĩa định dạng thứ hai.
- 33 lưu state đã version hoá kèm event log.
- 40 đặt luật seed do server sinh khi chơi online.
- 50 có test tất định chạy ở cả node và trình duyệt.
- xem lại nếu kích thước snapshot vượt ngưỡng ở 30 hoặc cần chống đoán seed mạnh hơn prng 32-bit.

chốt trạng thái `approved` khi đối chiếu với sổ quyết định ở 60.
