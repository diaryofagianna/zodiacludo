# ADR-0037 · linh vật lấy từ mô hình GLB, builder thủ tục là dự phòng

| trạng thái | ngày | người quyết định | thay thế |
| --- | --- | --- | --- |
| approved | 2026-12-20 | diaryofagianna | — |

## bối cảnh

repo có hai nguồn hình cho cùng một con giáp: 12 module dựng hình thủ tục trong `zodiac/builders/`, và 12 file `.glb` trong `assets/zodiac/`. trước quyết định này, `zodiacModels` chỉ nạp builder và không có `GLTFLoader` nào, nên 12 file `.glb` nằm im trong repo.

mô hình GLB đẹp và chi tiết hơn hẳn hình thủ tục, nhưng nặng hơn: 109-243 kb mỗi file so với 0 kb của builder, và 11-23 primitive mỗi mô hình.

## quyết định

1. **GLB là nguồn chính** cho 12 linh vật; builder thủ tục giữ vai trò dự phòng khi GLB nạp lỗi hoặc chưa xong.
2. Chuỗi dự phòng có ba bậc: GLB → builder thủ tục → ngựa đồ chơi `classic`, để cảnh không bao giờ trống.
3. Lúc nạp, gộp primitive theo vật liệu và chuẩn hoá về cao đúng một ô, chân ở `y = 0`.
4. Mỗi file mang một vật liệu `plastic_seat_N` đã nhuộm màu ghế lúc xuất; khi dựng quân phải nhuộm lại theo `SEAT_THEMES[seat].primary` để quân đúng màu ghế.

## phương án đã cân nhắc

| phương án | ưu | nhược |
| --- | --- | --- |
| chỉ builder thủ tục | 0 kb tải, ít draw call | hình khối thô, kém hấp dẫn |
| chỉ GLB, bỏ builder | một nguồn duy nhất | mất 3d khi mạng yếu; không có đường lùi |
| GLB chính, builder dự phòng | đẹp khi có mạng, vẫn chơi được khi lỗi | phải bảo trì cả hai bộ hình |

## hệ quả

- tải thêm khoảng 1,48 mib mô hình, phải tải lười theo con giáp được chọn, không tải cả 12 lúc mở.
- cả 12 file nằm dưới 150 kb/file sau khi nén geometry; 16 quân dùng instancing theo ghế (~28-33 draw call). risk-013 đã đóng; phép đo fps/draw call cuối cùng trên thiết bị thật là pc-002 ở 41.
- bậc builder dự phòng đã hoạt động: `buildZodiacPiece` nằm ở `src/scene/zodiac/shared.ts` (đế tiện, mắt đốm sáng, biểu cảm theo ghế), 12 wrapper tại `src/scene/zodiac/builders/` re-export `src/mascots/<id>.ts` (DEBT-005 đã đóng 2026-12-21).
- đổi sang CDN hay đổi gốc asset thì dùng `setZodiacAssetBase`.

liên kết: 22; q-010; req-cli-004; test-unit-057, test-unit-058, test-unit-060.
