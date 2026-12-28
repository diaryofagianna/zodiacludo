# 00 · readme & governance

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | — | — | 2026-12-22 |

> mục đích: chỉ cho người đọc mới biết bộ tài liệu gồm gì, đọc theo thứ tự nào, và viết thế nào.
> ngoài phạm vi: nội dung kỹ thuật của từng mảng (xem 01 đến 61).

## cách đọc bộ tài liệu

*người đọc mới bắt đầu từ đâu?*

| vai trò | đọc trước | đọc tiếp |
| --- | --- | --- |
| quyết định sản phẩm | 01, 03 | 20, 61 |
| lập trình client | 02, 10 | 11, 21, 22 |
| lập trình backend | 02, 11 | 31, 30, 32 |
| kiểm thử | 10, 11 | 50 |
| vận hành | 02, 41 | 32, 40 |

nhóm tài liệu và chiều phụ thuộc:

| nhóm | nội dung | tài liệu |
| --- | --- | --- |
| a · nền tảng | vì sao có sản phẩm, kiến trúc tổng, từ vựng | 00, 01, 02, 03 |
| b · miền game | luật, engine, bot — gốc của mọi thứ khác | 10, 11, 12 |
| c · client | chạy engine của b trên trình duyệt | 20, 21, 22 |
| d · online | bọc command và event của b thành message | 30, 31, 32, 33 |
| e · tin cậy và vận hành | áp lên cả client lẫn backend | 40, 41 |
| f · xuyên suốt | tham chiếu mọi nhóm | 50, 60, 61 |

a và b là gốc: c chạy engine của b; d bọc command và event của b thành message; e áp lên cả c lẫn d; f tham chiếu tất cả.

thứ tự viết theo phụ thuộc, không theo số: 00 → 01 → 03 → 02 → adr đầu tiên → 10 → 11 → 12 → 20 → 21 → 22 → 41 → 31 → 30 → 32 → 40 → 33. luật trước engine, engine trước giao thức; 31 viết trước 30 vì message phải bám trạng thái phòng.

## bản đồ tài liệu

*19 tài liệu, trạng thái và gate hiện tại là gì?*

| id | tài liệu | chủ sở hữu | trạng thái | gate |
| --- | --- | --- | --- | --- |
| 00 | [readme & governance](README.md) | diaryofagianna | approved | v1.0 |
| 01 | [product spec](01-product-spec.md) | diaryofagianna | approved | v1.0 |
| 02 | [architecture overview](02-architecture-overview.md) | diaryofagianna | approved | v1.0 |
| 03 | [glossary](03-glossary.md) | diaryofagianna | approved | v1.0 |
| 10 | [game rules](10-game-rules.md) | diaryofagianna | approved | v1.0 |
| 11 | [rules engine](11-rules-engine.md) | diaryofagianna | approved | v1.0 |
| 12 | [bot ai](12-bot-ai.md) | diaryofagianna | approved | v1.0 |
| 20 | [ux & game flow](20-ux-game-flow.md) | diaryofagianna | approved | v1.0 |
| 21 | [client architecture](21-client-architecture.md) | diaryofagianna | approved | v1.0 |
| 22 | [3d & assets](22-3d-assets.md) | diaryofagianna | approved | v1.0 |
| 30 | [multiplayer protocol](30-multiplayer-protocol.md) | diaryofagianna | approved | v1.1 |
| 31 | [room & session lifecycle](31-room-session-lifecycle.md) | diaryofagianna | approved | v1.1 |
| 32 | [backend architecture](32-backend-architecture.md) | diaryofagianna | approved | v1.1 |
| 33 | [data & persistence](33-data-persistence.md) | diaryofagianna | approved | v1.2 |
| 40 | [security, fair play & privacy](40-security-fair-play-privacy.md) | diaryofagianna | approved | v1.1 |
| 41 | [operations & delivery](41-operations-delivery.md) | diaryofagianna | approved | v1.0 |
| 50 | [test strategy](50-test-strategy.md) | diaryofagianna | approved | v1.0 |
| 60 | [decision log](60-decision-log.md) | diaryofagianna | approved | v1.0 |
| 61 | [risks & open questions](61-risks-open-questions.md) | diaryofagianna | approved | v1.0 |

14 tài liệu gate v1.0, 4 gate v1.1, 1 gate v1.2. phần online chỉ cần từ v1.1.

trạng thái hiện tại: cả 19 tài liệu đã có nội dung và đã gán chủ sở hữu (`diaryofagianna`, q-003 đã đóng), không còn mục `(điền)`. sổ quyết định có 51 adr. không còn câu hỏi mở trong 61; việc kiểm bằng người thật và thiết bị thật nằm ở 41, mục kiểm sau phát hành (pc-001, pc-002). cả 19 tài liệu đã được chủ sở hữu chuyển sang `approved` theo thứ tự phụ thuộc ở trên ngày 2026-12-21; `pc-001` vẫn là kiểm sau phát hành, còn `pc-002` đã đo và đóng ngày 2026-12-23 theo `exempt-002`.

## quy ước

*id, tên file, ngôn ngữ và thuật ngữ theo luật nào?*

| loại | mẫu id | sống ở | được trích dẫn từ |
| --- | --- | --- | --- |
| yêu cầu sản phẩm | req-prod-001 | 01 | 02, 10, 50 |
| yêu cầu miền | req-rule-001, req-dice-001, req-seat-001, req-proto-001, req-eng-001, req-cli-001, req-ops-001 | tài liệu miền của nó: 10, 11, 21, 30, 31, 41 | 01, 50 |
| acceptance criteria | ac-01 | 01 | 50 |
| luật chơi | r-001 | 10 | 11, 12, 50 |
| quyết định | adr-0001 | adr/ | mọi tài liệu |
| rủi ro và câu hỏi mở | risk-001, q-001 | 61 | 60 |
| test | test-<tầng>-001 | 50 | ma trận truy vết |
| khóa idempotency | uuid v7 | 30 | 32 |
| kiểm sau phát hành | pc-001 | 41 | 60, adr/ |

tầng của test: `unit`, `prop`, `sim`, `e2e`, `sec`, `proto`, `perf`, `i18n`, `a11y`, `load`; ví dụ `test-unit-011`, `test-prop-004`, `test-e2e-008`. yêu cầu sản phẩm ở 01 trích dẫn yêu cầu miền thay vì chép lại phát biểu của chúng.

| đối tượng | quy ước | ví dụ |
| --- | --- | --- |
| tên file | `nn-slug.md`, nn là số hai chữ số, chữ số đầu là nhóm | `11-rules-engine.md` |
| adr | `adr/ADR-NNNN-slug.md` | `adr/ADR-0003-protocol-sequence-snapshot.md` |
| tài liệu mới | lấy số trống kế tiếp trong nhóm, không đánh số lại | `13-...` |
| yêu cầu | `req-<miền>-NNN`, miền là prod, rule, dice, seat, proto, eng, cli, ops | `req-rule-002` |
| acceptance criteria | `ac-NN` | `ac-09` |
| test | `test-<tầng>-NNN` | `test-prop-004` |
| command | chữ thường, tiếng anh, động từ | `roll`, `move`, `take_control` |
| event | chữ thường, tiếng anh, quá khứ | `rolled`, `moved`, `turnended`, `matchended` |
| trạng thái | chữ thường, tiếng anh | `waiting`, `playing`, `awaiting_roll` |
| message | chữ thường, trùng tên command hoặc event mà nó bọc | `matchended`, `snapshot` |

nhóm số: 0x nền tảng, 1x miền game, 2x client, 3x online, 4x tin cậy và vận hành, 5x test, 6x quyết định và rủi ro.

ranh giới hợp đồng:

- command và event của miền game thuộc 11.
- envelope, sequence và snapshot thuộc 30.
- message ở 30 bọc command và event của 11, không định nghĩa lại.
- luật ở 10, thuật ngữ ở 03, quyết định ở 60, rủi ro ở 61. nơi khác chỉ link, không chép lại.

ngôn ngữ: văn xuôi tiếng việt; identifier, tên message và tên trạng thái bằng tiếng anh; thuật ngữ theo 03.

ma trận truy vết sinh từ tag trong test (ví dụ tên rule id trong tên test), không duy trì tay; chi tiết ở 50.

mục chưa cần cho gate hiện tại: giữ tiêu đề và ghi “chưa cần, xem gate”.

## quy trình thay đổi

*ai được đổi tài liệu approved, và ghi thay đổi ở đâu?*

| trạng thái | nghĩa | điều kiện chuyển sang trạng thái này |
| --- | --- | --- |
| draft | đang viết, đổi tự do | tạo file từ khung |
| review | chờ đọc lại | đủ mục bắt buộc cho gate |
| approved | là chuẩn để code; đổi phải ghi adr hoặc lịch sử thay đổi | mọi câu hỏi mở chặn gate đã đóng trong 61 |
| superseded | đã có bản thay thế | link tới tài liệu hoặc adr thay thế |

- mỗi tài liệu có đúng một chủ sở hữu, ghi ở header. chủ sở hữu là người duy nhất chuyển sang approved.
- chưa gán chủ sở hữu thì ghi `(tên)` và tài liệu không được approved; q-003 ở 61 theo dõi việc này.
- sửa tài liệu approved: sửa nhỏ thì thêm dòng vào lịch sử thay đổi; đổi quyết định thì viết adr mới và đánh dấu bản cũ superseded.
- gate: tài liệu phải approved trước khi release đó bắt đầu code. thiếu gate thì hoãn release, không cắt tài liệu.
- mọi quyết định phát sinh trong lúc viết phải thành adr trong `adr/` và thêm một dòng vào bảng danh mục ở 60.
- mọi rủi ro và câu hỏi chưa chốt phải vào 61, không nằm rải trong tài liệu khác.

## tài liệu dành cho người chơi

không nằm trong 19 tài liệu gate ở trên: [chính sách dữ liệu](privacy-policy.md) — giải thích dữ liệu trên thiết bị, dữ liệu máy chủ, thời gian giữ và cách yêu cầu xoá. Cập nhật cùng commit khi release đụng dữ liệu cá nhân (checklist ở 41).

## definition of done

- [ ] header đầy đủ, trạng thái đúng
- [ ] mọi id là duy nhất và đúng mẫu
- [ ] mục chưa cần cho gate ghi “chưa cần, xem gate”
- [ ] thuật ngữ khớp 03
- [ ] quyết định phát sinh đã có adr trong 60
- [ ] không chép nội dung của tài liệu khác, chỉ link
- [ ] link nội bộ trỏ đúng file và đúng mục
- [ ] có dòng lịch sử thay đổi cho lần sửa cuối

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | cập nhật mẫu id theo bản đặc tả 01: req-<miền>-NNN, ac-NN, test-<tầng>-NNN | openhands |
| 2026-12-20 | đổi quy ước định danh command/event/message sang chữ thường theo 10 và 11 | openhands |
| 2026-12-20 | thêm khóa idempotency (`cmdId`) vào bảng mẫu id | openhands |
| 2026-12-20 | ghi trạng thái bộ tài liệu: 19 tài liệu có nội dung, 36 adr, 4 câu hỏi mở | openhands |
| 2026-12-21 | cập nhật số adr trong sổ quyết định từ 39 lên 40 sau adr-0040 | openhands |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | thêm liên kết tới chính sách dữ liệu dành cho người chơi (ngoài 19 tài liệu gate) | diaryofagianna |
| 2026-12-22 | cập nhật số adr trong sổ quyết định lên 45 (adr-0041 … adr-0045) | diaryofagianna |
| 2026-12-22 | cập nhật số adr trong sổ quyết định lên 46 (thêm adr-0046) | diaryofagianna |
| 2026-12-22 | cập nhật số adr trong sổ quyết định lên 47 (thêm adr-0047 mặc định hai xúc xắc) | diaryofagianna |
| 2026-12-24 | bổ sung `sim` và `load` vào danh sách tầng test cho khớp bảng tầng ở 50 | diaryofagianna |
| 2026-12-25 | hai ví dụ định dạng test id đổi từ `test-prop-002` (chưa từng được cấp) sang `test-prop-004` đang có | diaryofagianna |
| 2026-12-25 | cập nhật số adr trong sổ quyết định lên 48 (thêm adr-0048 nới ngân sách draw call 80 → 160) | diaryofagianna |
| 2026-12-27 | đếm lại adr trong sổ quyết định: 48 → 50 (thiếu adr-0049 ngày 2026-12-25 và adr-0050 ngày 2026-12-27) | diaryofagianna |
| 2026-12-28 | thêm adr-0051 (DIA-190) vào sổ quyết định: 50 → 51 | diaryofagianna |
