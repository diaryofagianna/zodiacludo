# ADR-0045 · chạm quân có một đích thì đi ngay, nhiều đích thì chọn bằng vòng sáng ô đích

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-22 | diaryofagianna | — |

## bối cảnh

Bản v1.0–v1.2 gom nước hợp lệ theo `moveId`: chạm một quân mà quân đó có hai cách đi trở lên (hai xúc xắc, ví dụ [4,4]: dùng tổng 8 hoặc dùng một viên 4) thì cảnh báo `onAmbiguousMove` và ui hiện bảng chọn "dùng tổng hay dùng một viên" (`ambiguousMoves`). Hai hệ quả không mong muốn:

- người chơi phải trải qua hai màn chọn cho một nước đi, và câu hỏi ở bảng chọn nói về **xúc xắc** chứ không phải **ô đích**, trong khi thứ người chơi nhìn thấy trên bàn là các ô đích;
- quân chỉ có một đích vẫn đi qua bảng chọn nếu có hai xúc xắc cùng cho đi tới cùng ô (`[1,1]` → cùng đích, cùng nước), làm cú chạm đơn giản thành hỏi thêm.

Yêu cầu `req-cli-014` là "đi quân một chạm, không hỏi xác nhận".

## quyết định

Gom nước hợp lệ theo **ô đích** (`toZone:toProgress`) bằng `groupMovesByDestination` trong `src/hooks/useGameSession.ts`:

- **một đích**: chạm quân là `handleExecuteMove` ngay, không hiện vòng đích, không hỏi gì thêm. Cùng đích dù từ xúc xắc nào cũng là một đích, nên `[1,1]` không còn hỏi.
- **từ hai đích trở lên**: chạm quân để chọn (`selectedHorse`), cảnh vẽ vòng sáng dưới từng ô đích, thanh xúc xắc đổi lời nhắc "chạm ô đích để đi"; chạm vòng nào thì đi tới đích đó. Chạm lại quân hoặc `Esc` để bỏ chọn.
- **không còn bảng chọn cách đi theo xúc xắc** khi chạm trên bàn: `onAmbiguousMove` vẫn nằm trong hợp đồng `ThreeBoardCanvas` nhưng cảnh không gọi; `handleAmbiguousMove` chỉ còn gọi `handleExecuteMove(options[0])` cho tương thích, và bảng `ambiguousMoves` trong `App.tsx` không còn được mở.
- **bàn phím**: `1`–`4` chọn quân (một đích đi ngay; nhiều đích thì chuyển vòng sáng sang đích kế tiếp), `enter` xác nhận vòng đang chọn.
- cảnh 3d chỉ vẽ vòng sáng ô đích khi quân đang chọn có từ hai đích (`destGroups.size < 2` thì bỏ qua).
- không đổi engine, không đổi hợp đồng mạng hay giao thức; quyết định này thuần client/ui.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| gom theo ô đích, một đích đi ngay, nhiều đích chọn vòng sáng (chọn) | đúng `req-cli-014`; người chơi chọn bằng thứ họ nhìn thấy trên bàn; bỏ một lớp modal | quân nhiều đích cần thêm một cú chạm vào vòng; cần thêm trạng thái chọn (`selectedHorse`) cho cảnh |
| giữ bảng chọn theo xúc xắc | không đổi gì | hai màn chọn, nói về xúc xắc thay vì ô đích, phạm `req-cli-014` |
| tự đi nước đầu tiên khi có nhiều đích | một chạm | đoán hộ người chơi, họ bị đưa sai đích |
| giữ bảng chọn chỉ cho trường hợp hai đích cùng quân | ít thay đổi | hai cơ chế chọn song song, thêm phức tạp |

## hệ quả

- `docs/20` bước 3/3b và `docs/21` phần bàn chơi và `docs/22` vòng sáng ô đích đã cập nhật theo quy tắc này.
- `test-unit-063` (trong `tests/v12.test.mjs`) kiểm gom theo đích, một đích đi ngay, hai đích `[4,4]` cần chọn giữa 8 và 12, và hai cách đi về cùng đích gộp làm một.
- `test-e2e-004` giữ nguyên id, chỉ chỉnh câu mô tả trong danh mục; `dự kiến: e2e-012` vẫn giữ chỗ như cũ.
- `scripts/gen-traceability.mjs` đọc tên module từ tiêu đề test nếu tiêu đề có nhắc đường dẫn `src/…` hoặc `workers/…`; nhờ vậy `test-unit-063` trỏ `src/hooks/useGameSession.ts` thay vì đoán `workers/room/auth.ts` theo file.
- `ambiguousMoves` trong `App.tsx` và khóa i18n `pickDieTitle` thành mã chết: có thể dọn ở lần refactor sau, chưa ảnh hưởng hành vi.
- chỉ cần build và deploy Pages lại; worker không đổi.

liên kết: 20 §luồng một lượt; 21 §bàn chơi; 22 §quân cờ; 50 §test-unit-063; req-cli-013; req-cli-014; adr-0044.
