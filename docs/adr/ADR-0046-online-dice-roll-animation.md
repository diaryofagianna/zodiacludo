# ADR-0046 · online cũng tung xúc xắc 3d và phát tiếng lắc khi nhận `rolled` rồi `snapshot`

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-22 | diaryofagianna | — |

## bối cảnh

`ThreeBoardCanvas` chỉ gọi `diceTriggerRef.current(lastDice)` khi `rollSignal` tăng (effect theo `[rollSignal]`). `rollSignal` do `useGameSession` giữ và chỉ tăng trong `commitRoll` — nhánh engine cục bộ (bot, tại chỗ). Ván online không chạy engine cục bộ: `handleOnlineSnapshot` chỉ `setOnlineGame(snapshot.gameState)`, nên `rollSignal` đứng ở 0 và xúc xắc 3d không lăn ở phòng chơi online dù snapshot có `lastDice` mới.

`snapshot.activeRollId` không dùng làm tín hiệu thay được: `GameState.roll.id` là `(state.roll?.id ?? 0) + 1` và `roll` bị xoá ở cuối lượt (`finishSessionWithEvents`, `advanceTurnWithEvents`), nên `roll.id` gần như luôn bằng `1`.

## quyết định

Server đã phát `rolled` rồi mới phát `snapshot` cuối batch (adr-0044). `useOnlineRoom` ghi nhớ điều đó:

- `onEvent` thấy `type === 'rolled'` (của bất kỳ ghế nào, người hay bot) thì đặt `pendingRollRef = true`.
- `onSnapshot` thấy `pendingRollRef` thì xoá cờ và `setRollSignal(v => v + 1)` trong cùng callback với `onGameState(snapshot)` — canvas nhận `rollSignal` mới cùng lúc với `gameState.lastDice` mới.
- `matchstarted` xoá cờ `pendingRollRef` rồi mới `requestSnapshot()` để snapshot catch-up của ván mới không kế thừa `rolled` của batch trước.
- `onEvent('rolled')` cũng gọi `soundFx.playDiceRoll()` — cùng tiếng xúc xắc lắc như ván local (`useGameSession.handleRoll` cho người chơi và vòng bot), cho mọi ghế đã được server xác nhận. `handleOnlineRoll` chỉ `soundFx.unlock()` rồi gửi lệnh; `handleRoll` ở `App` không gọi `localHandleRoll` khi đang online nên tiếng không bị phát đôi.
- `App.tsx` truyền `rollSignal={isOnlineMatch ? online.rollSignal : rollSignal}` — ván local giữ nguyên `useGameSession.rollSignal`.
- Không đổi hợp đồng mạng, không thêm message, không đổi engine hay luật.
- `threeBoardRuntime` ghi thuộc tính `data-dice-rolling="true"` trên khung cảnh trong lúc xúc xắc lăn và xoá khi `diceHandle.update` trả về `false` — quan sát được cho e2e (`test-e2e-027`), không dùng cho logic.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| đếm `rolled` trong `useOnlineRoom`, tăng `rollSignal` khi snapshot cùng batch tới (chọn) | dùng đúng thứ tự server đã phát (adr-0044); `gameState` và `rollSignal` cập nhật cùng callback; không đổi giao thức; khớp `rollSignal` của ván local | thêm một `useRef` + một `useState` trong hook; phụ thuộc worker phát `snapshot` sau `rolled` (đã cam kết ở adr-0044) |
| kích hoạt animation trong `onEvent('rolled')` | sớm hơn một frame | khi đó `gameState.lastDice` còn là giá trị cũ; cảnh sẽ lăn tới mặt xúc xắc cũ |
| so sánh `activeRollId` giữa hai snapshot | không cần nghe event | `roll.id` bị xoá cuối lượt nên gần như luôn là 1 → không phân biệt được |
| so sánh mảng `lastDice` giữa hai snapshot | không cần nghe event | hai lần tung liên tiếp trùng giá trị sẽ không lăn; ngược lại snapshot trùng `lastDice` khác nguồn (vd. reconnect) lại lăn oan |
| tự dựng animation trong `ThreeBoardCanvas` từ `gameState.roll` | không đụng hook | cảnh phải hiểu nhịp server thay vì chỉ nhận tín hiệu `rollSignal` |

## hệ quả

- Phòng chơi online lăn xúc xắc 3d mỗi lần server xác nhận `rolled` (cả lượt của người khác và bot), giống ván local.
- Tiếng lắc online đi theo đúng `soundFx` của ván local (`playDiceRoll`, 4 click Web Audio) và chịu cùng hạn chế mở khoá: `soundFx.unlock()` gọi khi bấm tung; tiếng tắt ở ghế khán giả cho tới khi có thao tác, và vẫn tắt trên mobile nếu chưa bật âm thanh (`zodiacludo_muted` mặc định tắt trên mobile).
- `ThreeBoardCanvas` giữ nguyên hợp đồng: vẫn chỉ nghe `rollSignal`; nguồn tín hiệu online nằm ở `useOnlineRoom`.
- `test-e2e-027` mở phòng, cho chủ phòng (ghế 0) tung, ghi lịch sử `data-dice-rolling` bằng MutationObserver trước khi bấm (0,34 s có thể lọt giữa hai lần poll nếu đọc sau), khẳng định thuộc tính từng lên `'true'` rồi tự về `null` — chờ tối đa 20 s vì các ghế bot kế tiếp có thể tung tiếp và giữ thuộc tính `'true'` lâu hơn 5 s. Chạy trên CI cần WebGL (swiftshader của trình duyệt CI); máy không có WebGL hiện khối "Trình duyệt chưa hỗ trợ 3D" nên canvas không mount — khi đó test fail vì thiếu canvas chứ không phải vì lỗi lăn.
- Tiếng lắc xúc xắc phát ở ván online qua `useOnlineRoom.onEvent('rolled')`; ván local giữ nguyên `useGameSession`. Các âm khác của local (di chuyển quân `hop`/`deploy`/`kick`/`finishSlot`, `noMoves`) sau đó phát từ cùng `useOnlineRoom.onEvent` nhờ `moved` mang thêm `kind`/`toZone`/`finishes` và `rolled` mang `skipped` (docs/30).
- `test-e2e-027` cũng đếm oscillator Web Audio (tiếng lắc là 4 click): bấm tung không tự phát thêm lần nữa, tiếng chỉ tới khi `rolled` của server về.
- `docs/22` ghi thời lượng animation tung xúc xắc 700 ms; thực tế `diceModel.ts` lăn 0,34 s (`animDuration`) — đã sửa lại trong docs/22 và docs/20 (2026-12-22).

liên kết: 21 §hợp đồng giữa ui và cảnh 3d; 22 §xúc xắc; 30 §snapshot; 50 §test-e2e-027; test-e2e-027; adr-0044.
