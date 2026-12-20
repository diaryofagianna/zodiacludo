# ADR-0007 · ci/cd và môi trường

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

có hai nơi phải deploy: frontend tĩnh lên github pages và backend lên cloudflare. cùng lúc, quy trình phát hành ở 41 yêu cầu kiểm tra gate tài liệu trước khi deploy production, và 50 yêu cầu chạy bộ test theo tầng.

ràng buộc:

- không có server ci riêng; dùng dịch vụ gắn với nơi lưu code.
- môi trường staging phải tách dữ liệu khỏi production.
- gate tài liệu là điều kiện của quy trình, nên phải kiểm tự động được, không dựa vào trí nhớ.
- rollback frontend phải nhanh, vì người chơi tải trang trực tiếp từ pages.

ràng buộc liên quan: 00 (gate, trạng thái tài liệu), 41 (môi trường, deploy, runbook), 50 (bộ test).

## quyết định

chưa chốt. đề xuất:

- github actions làm ci: lint, type check, unit, fixtures luật, build; mỗi pull request có preview.
- deploy frontend lên github pages từ nhánh phát hành; rollback bằng cách phát hành lại commit trước.
- deploy backend bằng wrangler: môi trường staging và production tách biệt, migration d1 chạy trước khi deploy worker.
- bước kiểm gate đọc header của 19 tài liệu và chặn deploy production nếu tài liệu của gate chưa approved.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| github actions cho tất cả | một nơi cấu hình, gần code | phải tự viết bước kiểm gate |
| cloudflare pages + workers build | tích hợp sẵn với backend | tách khỏi nơi lưu code, khó thấy toàn cảnh |
| deploy tay từ máy cá nhân | nhanh lúc đầu | không tái lập được, dễ quên bước test |
| không có staging, chỉ production | ít môi trường | không thử được migration và thay đổi giao thức |

## hệ quả

- 41 mô tả pipeline, môi trường, rollback và runbook.
- 00 phải giữ trạng thái tài liệu máy đọc được (header), để bước kiểm gate hoạt động.
- 50 xác định bộ test nào chạy ở bước nào.
- xem lại nếu github actions không đủ cho nhu cầu preview, hoặc nếu chi phí chạy ci vượt ngưỡng.

chốt trạng thái `approved` khi đối chiếu với sổ quyết định ở 60.
