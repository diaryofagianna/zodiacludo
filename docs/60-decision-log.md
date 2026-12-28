# 60 · decision log (adr)

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 00 | — | 2026-12-25 |

> mục đích: ghi mọi quyết định kèm lý do, để tra lại sau này và để biết quyết định nào đã có hiệu lực.
> ngoài phạm vi: rủi ro và câu hỏi chưa chốt (xem 61).

## vòng đời quyết định

```
flowchart LR
    o["open"] --> p["proposed"]
    p --> a["approved"]
    p -->|"từ chối"| r["rejected"]
    a -->|"thay thế"| s["superseded"]
    a -->|"hết hiệu lực"| d["deprecated"]
```

| trạng thái | ai duyệt | được code? |
| --- | --- | --- |
| open | — | không |
| proposed | tech lead và một người phản biện | chỉ sau cờ tính năng, mặc định tắt |
| approved | tech lead và người phụ trách phần liên quan | có |
| rejected | tech lead | không, giữ lại để tham khảo |
| superseded hoặc deprecated | tech lead | không |

quy tắc:

- adr **must** được merge cùng pr thay đổi hành vi; không có ngoại lệ "sửa code trước, ghi sau".
- quyết định mới thay quyết định cũ thì adr cũ đổi sang `superseded` và ghi id của adr mới, không xoá.
- `open` chỉ sống trong 61; khi chốt thì mở adr và đóng câu hỏi ở 61.
- trong file adr, cột thứ tư `thay thế` mang chiều **ADR mới → ADR bị thay thế**: chỉ ADR mới (`approved`) mới ghi link ADR cũ ở cột này; ADR bị thay thế (`superseded`) ghi `—` ở cột này và ghi blockquote "bị thay thế bởi …" ngay dưới bảng đầu trang.
- trong danh mục dưới đây, cột cuối `thay thế bởi` mang chiều ngược lại **ADR cũ → ADR thay thế**: chỉ dòng `superseded` có ô khác `—` và phải chứa link markdown tới ADR thay thế (kèm ghi chú nếu chỉ thay một phần). Hai chiều phải khớp nhau, kiểm tự động bằng `npm run check:adr` (`scripts/check-adr-lifecycle.mjs`) trong job CI `verify`.
- trạng thái `open` chỉ dùng cho câu hỏi/rủi ro ở `61`; mọi file ADR và dòng danh mục ADR không bao giờ mang trạng thái `open` (`proposed` còn lại chỉ khi chưa có code triển khai ngoài cờ tắt).

## mẫu một adr

```markdown
# ADR-nnnn · tiêu đề

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| proposed | yyyy-mm-dd | (tên) | — |

## bối cảnh
vấn đề, ràng buộc, số liệu.

## quyết định
một câu, kiểm chứng được.

## phương án đã cân nhắc
| phương án | ưu | nhược |

## hệ quả
tích cực, tiêu cực, việc phải làm, liên kết tới req, doc, test.
```

## danh mục adr

| id | tiêu đề | trạng thái | ngày | thay thế bởi |
| --- | --- | --- | --- | --- |
| [adr-0001](adr/ADR-0001-client-stack.md) | stack client | approved | 2026-12-20 | — |
| [adr-0002](adr/ADR-0002-state-format-and-rng.md) | định dạng state và cách sinh rng | approved | 2026-12-20 | — |
| [adr-0003](adr/ADR-0003-protocol-sequence-snapshot.md) | giao thức: sequence và snapshot | approved | 2026-12-20 | — |
| [adr-0004](adr/ADR-0004-durable-object-per-room.md) | một durable object cho mỗi phòng | approved | 2026-12-20 | — |
| [adr-0005](adr/ADR-0005-persistent-storage.md) | lưu trữ dữ liệu bền vững | approved | 2026-12-20 | — |
| [adr-0006](adr/ADR-0006-identity-and-fair-play.md) | mô hình danh tính và fair play | approved | 2026-12-20 | — |
| [adr-0007](adr/ADR-0007-cicd-and-environments.md) | ci/cd và môi trường | approved | 2026-12-20 | — |
| [adr-0008](adr/ADR-0008-leaderboard-scoring.md) | điểm bảng xếp hạng | approved | 2026-12-20 | — |
| [adr-0009](adr/ADR-0009-hosting-static-pages-cloudflare.md) | nền tảng chạy: pages tĩnh và cloudflare | approved | 2026-12-20 | — |
| [adr-0010](adr/ADR-0010-board-52-cells-no-safe.md) | bàn cờ: 52 ô, một quân mỗi ô, không ô an toàn | approved | 2026-12-20 | — |
| [adr-0011](adr/ADR-0011-coordinate-o-and-gate.md) | toạ độ `o` 0..51 và ô cửa `o = 51` | approved | 2026-12-20 | — |
| [adr-0012](adr/ADR-0012-deploy-on-one-or-six.md) | xuất quân bằng 1 hoặc 6 | approved | 2026-12-20 | — |
| [adr-0013](adr/ADR-0013-bonus-rolls-two-dice-only.md) | lượt thưởng chỉ có ở chế độ hai xúc xắc | superseded | 2026-12-21 | [adr-0040](adr/ADR-0040-bonus-roll-on-six-one-die.md) |
| [adr-0014](adr/ADR-0014-max-three-rolls.md) | tối đa 3 lần tung mỗi lượt gốc | approved | 2026-12-20 | — |
| [adr-0015](adr/ADR-0015-sum-or-split-maximal.md) | hai xúc xắc: chọn tổng hoặc tách, tách theo ràng buộc cực đại | approved | 2026-12-20 | — |
| [adr-0016](adr/ADR-0016-no-home-entry-same-session.md) | không vào đường đích trong cùng phiên tung sau khi tới cửa | approved | 2026-12-20 | — |
| [adr-0017](adr/ADR-0017-target-order-six-to-three.md) | nấc đích giao 6, 5, 4, 3 theo thứ tự vào | approved | 2026-12-20 | — |
| [adr-0018](adr/ADR-0018-no-overtaking-in-home.md) | không vượt nhau trong đường đích | approved | 2026-12-20 | — |
| [adr-0019](adr/ADR-0019-turn-cap-400.md) | trần 400 lượt gốc mỗi ván | superseded | 2026-12-20 | [adr-0041](adr/ADR-0041-turn-cap-2000-winner-by-standings.md) |
| [adr-0020](adr/ADR-0020-ranking-groups-and-progress.md) | xếp hạng nhóm a/b cộng điểm tiến độ | approved | 2026-12-20 | — |
| [adr-0021](adr/ADR-0021-seat-fields-and-controller-epoch.md) | bốn trường trạng thái ghế và `controllerEpoch` | approved | 2026-12-20 | — |
| [adr-0022](adr/ADR-0022-seat-hold-45-60.md) | 45 giây phát hiện, 60 giây giữ chỗ, rồi bot tiếp quản | approved | 2026-12-20 | — |
| [adr-0023](adr/ADR-0023-resume-token.md) | resume token 128-bit, một kết nối mỗi ghế | approved | 2026-12-20 | — |
| [adr-0024](adr/ADR-0024-room-code-six-chars.md) | mã phòng 6 ký tự, `idFromName`, không dùng kv | approved | 2026-12-20 | — |
| [adr-0025](adr/ADR-0025-snapshot-every-move.md) | snapshot sau mỗi nước đi cộng event log đầy đủ | approved | 2026-12-20 | — |
| [adr-0026](adr/ADR-0026-replay-30-days-d1.md) | replay chép sang d1, giữ 30 ngày | superseded | 2026-12-20 | [adr-0042](adr/ADR-0042-replay-online-deferred-to-v1.2.md) (phần tiếp cận replay v1.1) |
| [adr-0027](adr/ADR-0027-pwa-offline-bot-local.md) | pwa precache; offline chỉ cho bot và tại chỗ | approved | 2026-12-20 | — |
| [adr-0037](adr/ADR-0037-glb-mascots-with-procedural-fallback.md) | linh vật lấy từ GLB, builder thủ tục là dự phòng | approved | 2026-12-20 | — |
| [adr-0038](adr/ADR-0038-bot-smart-win-rate-band.md) | bot `smart` phải thắng 35-55% trên 1000 ván 4 người | approved | 2026-12-20 | — |
| [adr-0039](adr/ADR-0039-one-mascot-per-match.md) | mỗi con giáp chỉ thuộc một ghế trong một ván, `classic` được miễn | approved | 2026-12-20 | — |
| [adr-0028](adr/ADR-0028-three-languages.md) | ba ngôn ngữ vi, en, ru | approved | 2026-12-20 | — |
| [adr-0029](adr/ADR-0029-stop-retry-after-60s.md) | sau 60 giây thất bại thì dừng hẹn giờ tự thử | approved | 2026-12-20 | — |
| [adr-0030](adr/ADR-0030-chat-and-reports.md) | chat có lọc, báo cáo có hạn 7 ngày, tắt chat khi quá tải | approved | 2026-12-20 | — |
| [adr-0031](adr/ADR-0031-default-one-die.md) | mặc định một xúc xắc | superseded | 2026-12-20 | [adr-0047](adr/ADR-0047-default-two-dice.md) |
| [adr-0032](adr/ADR-0032-guest-local-and-linking.md) | guest lưu cục bộ, liên kết tài khoản theo quy tắc hợp nhất | approved | 2026-12-20 | — |
| [adr-0033](adr/ADR-0033-bot-takeover-casual.md) | bot tiếp quản ghế người luôn dùng mức casual | approved | 2026-12-20 | — |
| [adr-0034](adr/ADR-0034-mascots-are-cosmetic.md) | 12 linh vật chỉ là ngoại hình | approved | 2026-12-20 | — |
| [adr-0035](adr/ADR-0035-no-matchmaking-friends-tournaments.md) | không matchmaking công khai, không bạn bè, không giải đấu | rejected | 2026-12-20 | — |
| [adr-0036](adr/ADR-0036-block-by-seat.md) | chặn người chơi theo ghế | proposed | 2026-12-20 | — |
| [adr-0040](adr/ADR-0040-bonus-roll-on-six-one-die.md) | một xúc xắc thưởng lần tung khi ra 6 | approved | 2026-12-21 | — |
| [adr-0041](adr/ADR-0041-turn-cap-2000-winner-by-standings.md) | trần 2000 lượt gốc; chạm trần thì ghế dẫn đầu xếp hạng thắng | approved | 2026-12-21 | — |
| [adr-0042](adr/ADR-0042-replay-online-deferred-to-v1.2.md) | dời replay online sang v1.2; v1.1 chỉ giữ lưu event ở d1 | approved | 2026-12-22 | — |
| [adr-0043](adr/ADR-0043-global-rate-limit-shard.md) | rate limit tạo/tham gia phòng bằng durable object shard theo actor | approved | 2026-12-22 | — |
| [adr-0044](adr/ADR-0044-push-snapshot-per-event-batch.md) | đẩy snapshot sau mỗi batch event trận, client không tự dựng state | approved | 2026-12-22 | — |
| [adr-0045](adr/ADR-0045-tap-horse-single-destination.md) | chạm quân có một đích đi ngay, nhiều đích chọn bằng vòng sáng ô đích | approved | 2026-12-22 | — |
| [adr-0046](adr/ADR-0046-online-dice-roll-animation.md) | online cũng tung xúc xắc 3d và phát tiếng lắc khi nhận `rolled` rồi `snapshot` | approved | 2026-12-22 | — |
| [adr-0047](adr/ADR-0047-default-two-dice.md) | mặc định hai xúc xắc | approved | 2026-12-22 | — |
| [adr-0048](adr/ADR-0048-draw-call-budget-160.md) | nới ngân sách draw call mỗi khung từ ≤ 80 lên ≤ 160 | approved | 2026-12-25 | — |
| [adr-0049](adr/ADR-0049-client-stack-and-main-thread-bot.md) | hoàn thiện hợp đồng stack client và bot chạy main thread | approved | 2026-12-25 | — |
| [adr-0050](adr/ADR-0050-one-die-long-mode-scope.md) | một xúc xắc là biến thể ván dài; giữ trần 2000 và dải thắng bot | approved | 2026-12-27 | — |
| [adr-0051](adr/ADR-0051-finished-win-band-one-die.md) | dải thắng trên nhóm ván tự kết thúc; sàn riêng 30–55% cho một xúc xắc | approved | 2026-12-28 | — |

## đối chiếu với sổ quyết định nguồn

bản đặc tả nguồn đánh số adr-001 đến adr-034 theo một hệ khác. bảng dưới để tra khi đọc lại tài liệu cũ:

| nguồn | adr ở đây | ghi chú |
| --- | --- | --- |
| adr-001 engine chạy server-side | adr-0004 | gộp vào quyết định durable object và luật server-authoritative |
| adr-002 frontend tĩnh và cloudflare | adr-0009 | |
| adr-003 stack react, ts, vite, three | adr-0001 | |
| adr-004 bàn 52 ô, một quân mỗi ô | adr-0010 | bản nguồn còn nói "không ô an toàn" ở adr-008, đã gộp |
| adr-005 toạ độ `o` và ô cửa | adr-0011 | |
| adr-006 xuất quân 1 hoặc 6 | adr-0012 | |
| adr-007 không thưởng khi ra 6 | adr-0013 | adr-0013 đã superseded; adr-0040 thưởng khi ra 6 ở một xúc xắc |
| adr-008 tối đa 3 lần tung | adr-0014 | |
| adr-009 tổng hoặc tách, ràng buộc cực đại | adr-0015 | |
| adr-010 không vào đích cùng phiên | adr-0016 | |
| adr-011 nấc đích 6, 5, 4, 3 | adr-0017 | |
| adr-012 không vượt trong đích | adr-0018 | |
| adr-013 trần 400 lượt | adr-0019 | |
| adr-014 xếp hạng nhóm a/b | adr-0020 | |
| adr-015 bốn trường ghế và epoch | adr-0021 | |
| adr-016 45 giây, 60 giây, take control | adr-0022 | |
| adr-017 resume token | adr-0023 | |
| adr-018 mã phòng 6 ký tự, không kv | adr-0024 | |
| adr-019 snapshot và event log | adr-0025 | |
| adr-020 replay 30 ngày | adr-0026 | |
| adr-021 pwa offline cho bot và local | adr-0027 | |
| adr-022 ba ngôn ngữ | adr-0028 | |
| adr-023 dừng tự thử sau 60 giây | adr-0029 | đã duyệt `approved` ngày 2026-12-25 (DIA-139, owner diaryofagianna); hành vi khớp `30` §backoff |
| adr-024 công thức điểm xếp hạng | adr-0008 | bản nguồn để `open`, ở đây đã chốt |
| adr-025 ngưỡng win rate của bot smart | adr-0038 | q-008 đã đóng bằng adr-0038 (35–55%, mục tiêu 40%) |
| adr-026 chat, báo cáo, tắt chat khi quá tải | adr-0030 | |
| adr-027 vật phẩm, nhiệm vụ, thành tích | — | ngoài phạm vi 01 §8.1, chưa mở adr |
| adr-028 chặn theo ghế | adr-0036 | giữ `proposed`, làm ở v1.2 |
| adr-029 không matchmaking, bạn bè, giải đấu | adr-0035 | giữ `rejected` để nhắc lại lý do |
| adr-030 mặc định một xúc xắc | adr-0031 | |
| adr-031 guest cục bộ và liên kết tài khoản | adr-0032 | |
| adr-032 bot tiếp quản dùng casual | adr-0033 | |
| adr-033 12 linh vật chỉ là ngoại hình | adr-0034 | |
| adr-034 lộ trình v1.0, v1.1, v1.2 | — | sống ở 01 §9 và q-006 |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung và bảy adr đầu tiên | openhands |
| 2026-12-20 | thêm adr-0008 (điểm bảng xếp hạng) để đóng q-007 | openhands |
| 2026-12-20 | thêm vòng đời quyết định, mẫu adr, 28 adr từ sổ quyết định nguồn, bảng đối chiếu số hiệu, chuyển tám adr đầu sang approved | openhands |
| 2026-12-21 | thêm adr-0040 (một xúc xắc thưởng lần tung khi ra 6), chuyển adr-0013 sang superseded | diaryofagianna |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | thêm adr-0042 (dời replay online sang v1.2); đánh dấu adr-0026 bị thay thế ở phần tiếp cận, giữ nguyên phần archive/retention | diaryofagianna |
| 2026-12-22 | thêm adr-0043 (shard do theo actor cho rate limit tạo/tham gia phòng) | diaryofagianna |
| 2026-12-22 | thêm adr-0044 (server đẩy snapshot cuối mỗi batch event trận; client không tự dựng state) | diaryofagianna |
| 2026-12-22 | sau review 89613c2: mở rộng snapshot sang lobby, ack lệnh chờ theo ghế, prune shard 24h, rate limit kiểm cả IP + guestId, sửa `pieceId` nước đi online | diaryofagianna |
| 2026-12-22 | chốt lại adr-0008 (bỏ "chưa chốt. đề xuất:"), thống nhất ngưỡng 10 ván / `LIMIT 100`; migration `0002` cho auth + `participant_token_hash`; replay fail-closed ngay cả khi bật cờ; thêm checklist v1.2 ở 41 | diaryofagianna |
| 2026-12-22 | thêm adr-0045 (chạm quân một đích đi ngay, nhiều đích chọn bằng vòng sáng ô đích thay bảng chọn xúc xắc) | diaryofagianna |
| 2026-12-22 | thêm adr-0046 (online: `useOnlineRoom` tăng `rollSignal` khi `snapshot` cùng batch `rolled` tới; `App` chọn `rollSignal` theo chế độ; `data-dice-rolling` cho e2e) | diaryofagianna |
| 2026-12-22 | adr-0046 mở rộng: `useOnlineRoom.onEvent('rolled')` phát `soundFx.playDiceRoll()`; `handleOnlineRoll` chỉ `unlock()`, `handleRoll` không gọi bản local khi online để không phát đôi | diaryofagianna |
| 2026-12-22 | thêm adr-0047 (mặc định hai xúc xắc); chuyển adr-0031 sang superseded | diaryofagianna |
| 2026-12-24 | sửa mapping adr-025 → adr-0038 (q-008 đã đóng); sửa hệ quả adr-0042 về cờ `PUBLIC_REPLAY_ENABLED` (mặc định false trong mã, `wrangler.toml` đặt true sau gate v1.2); sửa quyết định adr-0001 cho khớp code/21 và q-001 (three.js trực tiếp) | diaryofagianna |
| 2026-12-24 | DIA-164: chọn oxlint làm linter độc lập thay vì ESLint + typescript-eslint vì `typescript@7.1.2` là bản native không còn JS compiler API; cấu hình `.oxlintrc.json` (correctness = error), script `lint --deny-warnings`, CI tách bước typecheck/lint. DIA-165: coverage toàn phạm vi UI đo bằng LCOV (`scripts/check-coverage.mjs`), phạm vi chấp nhận = 26 file logic thuần Node (ghi rõ ở docs/50), file không được nạp tính 0%; lớp React/3D giữ cổng browser E2E; `onlineConfig` dùng `import.meta.env?.` để nạp được trong Node | diaryofagianna |
| 2026-12-24 | DIA-136: diễn tập restore (`scripts/rehearse-restore.mjs`) nạp vào **D1 scratch tạo mới rồi xoá**, production chỉ đọc đối chiếu — không dùng lệnh restore ghi đè production cho diễn tập; integrity vật lý kiểm trên SQLite đã restore vì D1 chặn `PRAGMA integrity_check` (SQLITE_AUTH), đếm dòng theo lô 5 bảng vì D1 giới hạn compound SELECT; plaintext (kể cả bản export round-trip) nghiền 3 lượt random rồi unlink trong `finally`; chế độ local chỉ để tự kiểm chứng đường ống, không tính là diễn tập prod | diaryofagianna |
| 2026-12-24 | DIA-136 thực thi local từ artifact backup thật: run `51568974628`, decrypt age v1.4.0, restore Wrangler D1 local 14 bảng, SQLite integrity `ok`, RTO `239853 ms`, plaintext cleanup thành công; remote D1 scratch drill được ghi nhận PASS ở mục tiếp theo; lần local không ghi production (evidence: `reports/restore-rehearsal-51568974628.json`) | diaryofagianna |
| 2026-12-24 | DIA-136 thực thi remote scratch từ artifact backup thật: run `51568974628`, scratch `a453bbe9-1460-44b5-b6b0-7cdce3699d2e` tạo mới, restore 14 bảng, SQLite integrity `ok`, schema khớp production, `rowCountDeltas={}`, 48.791 dòng, RTO `102586 ms`; scratch và plaintext đã xóa, `cleanup.errors=[]`, Cloudflare inventory sau cleanup chỉ còn production; production chỉ đọc, không ghi (evidence: `reports/restore-rehearsal-51568974628-remote.json`) | diaryofagianna |
| 2026-12-24 | DIA-136 vận hành định kỳ: lặp lại restore backup D1 vào scratch mới vào ngày đầu mỗi quý; bắt buộc kiểm tra private key age còn giải mã được artifact gần nhất bằng null sink, kiểm ACL và nơi lưu key ngoài repository; so schema/row counts với production chỉ đọc, xác nhận integrity/RTO/cleanup, lưu report; tuyệt đối không commit hoặc truyền private key/plaintext | diaryofagianna |
| 2026-12-24 | DIA-136 xác minh lại private key age: `scripts/verify-d1-backup-key.ps1` trả `PASS` cho artifact `51568974628`, age v1.4.0, SHA-256 khớp, decrypt exit code 0; key ở ngoài repository, không phát hiện quyền đọc rộng trong ACL, không tạo plaintext trên ổ đĩa (evidence metadata: `reports/backup-key-verification-51568974628-20261224.json`) | diaryofagianna |
| 2026-12-25 | thêm adr-0048 (DIA-177): chốt ngân sách draw call mỗi khung ≤ 160 thay cho ≤ 80 cũ, theo số đo pc-002 run4 109 max trên iPhone 17 Pro Max và Samsung Galaxy S10+; giữ nguyên ngân sách tam giác ≤ 150k và ngưỡng fps; cập nhật liên kết ở docs/22, docs/50, docs/61 | diaryofagianna |
| 2026-12-25 | DIA-139: owner `diaryofagianna` duyệt adr-0029 `proposed` → `approved` (khớp `30` §backoff và `netClient.ts`); chuẩn hoá chiều cột `thay thế` (file ADR: mới → cũ) và `thay thế bởi` (danh mục: cũ → mới) ở 0040/0041/0042/0047, 0013/0019/0026/0031; link hoá ô `thay thế bởi` của 0019/0026; sửa mapping adr-023; thêm adr-0049 (stack client và bot main thread, DIA-82); thêm cổng `npm run check:adr` | diaryofagianna |
| 2026-12-27 | thêm adr-0050 (DIA-183): công bố một xúc xắc là biến thể ván dài; giữ `TURN_CAP` 2000 và dải adr-0038; cập nhật 10 §tổng quan ván chơi, §trần lượt, §biến thể luật, `req-dice-002` và nhãn `oneDiceLong` ở năm điểm chọn một xúc xắc trong UI | diaryofagianna |
| 2026-12-27 | mở DIA-190 (kiểm dải 35–55% trên `finished.smartWinPct`) và DIA-191 (đo ghế dẫn đầu ở lượt N thắng chung cuộc, N = 800/1200/1600) cho hai mục chưa làm của adr-0050; ghi liên kết vào §hệ quả và dòng liên kết của adr-0050 | diaryofagianna |
| 2026-12-28 | thêm adr-0051 (DIA-190): giữ dải tổng 35–55% (adr-0038) và thêm assert `finished.smartWinPct` — hai xúc xắc 35–55%, một xúc xắc 30–55% (số đo 33,33% dưới sàn 35%); cập nhật `test-sim-002`, `docs/50` và liên kết ở adr-0038/adr-0050 | diaryofagianna |
