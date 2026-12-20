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

- tải thêm khoảng 1.9 mb mô hình, phải tải lười theo con giáp được chọn, không tải cả 12 lúc mở.
- 5 file vượt ngân sách 150 kb và 16 quân có thể tới 160 draw call: xem DEBT-006 và risk-013.
- bậc builder hiện chưa gọi được: 12 builder thật nằm ở `zodiacludo/src/mascots/`, `zodiacModels.ts` lại import `./zodiac/builders/`, và hàm nối `buildZodiacPiece` chưa tồn tại (DEBT-005). trước khi cần chế độ không có GLB thì phải viết hàm nối đó, và khi ấy builder mới phải giữ tsc sạch.
- đổi sang CDN hay đổi gốc asset thì dùng `setZodiacAssetBase`.

liên kết: 22; q-010; req-cli-004; test-unit-057, test-unit-058, test-unit-060.
