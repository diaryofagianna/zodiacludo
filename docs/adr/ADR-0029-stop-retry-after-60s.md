# ADR-0029 · sau 60 giây thất bại thì dừng hẹn giờ tự thử

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

> 2026-12-25: product owner `diaryofagianna` duyệt chuyển từ `proposed` sang `approved` trong DIA-139. Hành vi này đã được `30` §backoff (bản approved) quy định từ trước và đang chạy trong `src/game/netClient.ts` (`RECONNECT_MAX_DURATION_MS = 60_000`) không cờ tính năng; ngày trong bảng giữ ngày mở adr (`2026-12-20`), ngày duyệt ghi tại blockquote này.

## bối cảnh

hai chỗ trong đặc tả nguồn nói ngược nhau; thử mãi cũng tốn pin và sinh log rác.

## quyết định

thử lại theo backoff tới 60 giây; sau đó chuyển disconnected và chỉ thử lại khi có sự kiện mạng hoặc người dùng bấm.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| thử mãi | có thể tự phục hồi muộn | tốn pin, log rác |
| dừng ngay khi lỗi | tiết kiệm | không quay lại được khi mạng có lại |

## hệ quả

- đã được product owner duyệt ngày 2026-12-25 (xem blockquote đầu trang); hành vi chạy chính thức không sau cờ mặc định tắt.
- ui phải có nút vào lại trận.

liên kết: 30; req-proto-007; r-adr-0029 trong `tests/roomEntryRetry.test.mjs`.

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-25 | DIA-139: owner `diaryofagianna` phê duyệt `proposed` → `approved`; đồng bộ `docs/60` và bảng đối chiếu nguồn (adr-023) | diaryofagianna |
