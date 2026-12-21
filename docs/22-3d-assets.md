# 22 · 3d & assets

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | draft | v1.0 | 20, 21 | adr-0001 | 2026-12-21 |

> mục đích: định nghĩa cảnh 3d, camera, linh vật, asset và ngân sách hiệu năng.
> ngoài phạm vi: luật (xem 10), logic giao diện (xem 21), kiểm thử hiệu năng (xem 50).

yêu cầu miền `req-cli-*` về camera và cảnh 3d phát biểu ở đây.

## cảnh và render

```
<Canvas dpr={[1, 2]} shadows={quality.shadows}>
  <CameraRig />
  <Board />                 // 1 mesh + texture nướng sẵn
  <HomePaths />             // 4 × 6 nấc
  <Pieces />                // instancedMesh, 16 instance
  <Dice />                  // 1 hoặc 2 viên
  <Mascots />               // chỉ lobby và hud, không trên bàn
  <Effects />               // particle ≤ 32
  <Lights />                // 1 directional + 1 ambient + 1 hemisphere
</Canvas>
```

| đối tượng | vai trò | tạo bởi | cập nhật khi |
| --- | --- | --- | --- |
| bàn cờ | 52 ô vòng ngoài và 4 đường đích | một mesh, texture nướng sẵn | chỉ khi đổi mức chất lượng |
| quân cờ | 16 quân, một `instancedMesh` | một geometry dùng chung | event `moved`, `captured`, `matchended` |
| xúc xắc | 1 hoặc 2 viên | mesh riêng theo `diceMode` | event `rolled` |
| linh vật | 12 con, hiển thị ở lobby và hud | module hoặc mô hình (xem dưới) | khi chọn con giáp |
| hiệu ứng | particle cho bắt quân và hoàn tất | pool cố định | event tương ứng |

### quân cờ

- `instancedMesh` 16 instance, `instanceColor` theo ghế (đỏ, lục, vàng, lam).
- mỗi instance chỉ có `position`, `quaternion`, `scale`; **must not** tạo mesh riêng cho từng quân.
- chọn quân: raycast lên hitbox proxy (hình trụ cao 1.2 đơn vị), không raycast lên mesh chi tiết.
- đánh dấu nước hợp lệ: vòng sáng dưới ô đích kèm nhấp nháy; tắt nhấp nháy khi reduced motion.
- quân bị bắt: cung parabol về chuồng 400 ms rồi mới cập nhật instance.
- hoàn tất: thu nhỏ và particle 600 ms.

### xúc xắc

- 1 hoặc 2 mesh; 6 mặt dùng material atlas.
- animation lăn 700 ms rồi dừng đúng mặt.
- kết quả **must** lấy từ event `rolled`, không lấy từ animation.
- chế độ hai xúc xắc: hiện cả hai viên, đánh dấu viên đã dùng.

## camera

| thao tác | máy tính | mobile |
| --- | --- | --- |
| xoay bàn | kéo chuột | vuốt một ngón |
| zoom | cuộn chuột | pinch hai ngón hoặc nút +/− |
| về mặc định | nút reset | nút reset |
| khoá xoay và zoom | nút khoá | nút khoá |

- preset mặc định: góc nhìn chéo 45°, `fov` 38°.
- khoá camera: về preset, tắt input xoay và zoom, giữ nguyên mức zoom hiện tại.
- nội suy bằng gsap `power2.out`, 500 ms; không cắt cứng.
- clamp `pitch` 25°–90°, `distance` 10–30, `y > 2` để không xuyên bàn.
- resize hoặc đổi hướng: tính lại framing, giữ preset.
- reduced motion: không zoom camera, chuyển preset bằng cắt.

## linh vật

| mascot id | tên | mô hình | module | hoạt ảnh |
| --- | --- | --- | --- | --- |
| `ty` | Tý (chuột) | `ty-chuot.glb` | `ty.ts` | idle dùng chung |
| `suu` | Sửu (trâu) | `suu-trau.glb` | `suu.ts` | idle dùng chung |
| `dan` | Dần (hổ) | `dan-ho.glb` | `dan.ts` | idle dùng chung |
| `mao` | Mão (mèo) | `mao-meo.glb` | `mao.ts` | idle dùng chung |
| `thin` | Thìn (rồng) | `thin-rong.glb` | `thin.ts` | idle dùng chung |
| `ty_snake` | Tỵ (rắn) | `ty-ran.glb` | `ty_snake.ts` | idle dùng chung |
| `ngo` | Ngọ (ngựa) | `ngo-ngua.glb` | `ngo.ts` | idle dùng chung |
| `mui` | Mùi (dê) | `mui-de.glb` | `mui.ts` | idle dùng chung |
| `than` | Thân (khỉ) | `than-khi.glb` | `than.ts` | idle dùng chung |
| `dau` | Dậu (gà) | `dau-ga.glb` | `dau.ts` | idle dùng chung |
| `tuat` | Tuất (chó) | `tuat-cho.glb` | `tuat.ts` | idle dùng chung |
| `hoi` | Hợi (lợn) | `hoi-heo.glb` | `hoi.ts` | idle dùng chung |

mọi linh vật thủ tục dùng chung nền đế tiện, vòng cổ vàng, bóng tiếp đất, mắt hoạt hình có đốm sáng và bộ hoạt ảnh biểu cảm (chớp mắt, liếc mắt, lắc tai, nghiêng thân theo từng ghế) do `src/scene/zodiac/shared.ts` điều khiển; hoạt ảnh xương riêng cho từng con là việc của bản sau, không chặn v1.0.

tên và `mascot id` lấy từ 03, không đặt lại ở đây. tên file mô hình dùng tên việt không dấu; `mascot id` của Tỵ là `ty_snake` vì `ty` đã là Tý, còn file mô hình là `ty-ran.glb`.

- linh vật **must not** thay đổi hitbox, màu ghế hay luật.
- 01 §5.2 cho phép hai người chọn cùng con giáp; bản đặc tả client lại từ chối trùng và khoá con giáp đã có người chọn. tài liệu này ghi theo 01 và mở q-011 để chốt; nếu chốt cấm trùng thì phải sửa 01 §5.2 và `ac-05` trước.
- đang tồn tại cả mô hình `.glb` và module dựng hình thủ tục; chốt cái nào là nguồn chính ở q-010.

### hợp đồng module linh vật

nếu module là nguồn chính, mọi module nhận cùng một tham số và không đọc gì khác:

| tham số | dùng để | bắt buộc |
| --- | --- | --- |
| `bodyGroup` | nhóm chứa thân; mọi mesh của con giáp gắn vào đây | có |
| `head` | đầu dùng chung; mỗi con chỉ chỉnh `scale` và vị trí | có |
| `plasticMat` | vật liệu nhựa chính của linh vật | có |
| `mats` | kit vật liệu dùng chung: mắt, mõm, sừng, nơ, yên | có |
| `geos` | kit hình học dùng chung: tai, mõm, lỗ mũi, dây cương, bờm | không (8/12 con dùng) |
| `castShadows` | bật hoặc tắt đổ bóng theo mức chất lượng | có |
| `trackGeo` | đăng ký geometry để giải phóng khi gỡ cảnh | có |
| `earGroups` | tai dùng chung, xoay theo hướng nhìn | có |
| `setEyeLayout` | đặt vị trí mắt theo tỉ lệ đầu | có |
| `trackMat` | vật liệu riêng cho con cần chất liệu khác | không (2/12 con dùng) |

quy ước đặt tên trong module:

- hằng số riêng: `UPPER_SNAKE` với tiền tố tên con, ví dụ `SUU_HORN_BASE_RADIUS`, `DAN_TAIL_END_RADIUS`, `HOI_CURLY_TAIL_RADIUS`.
- hàm dựng hình riêng: `create<Con><BộPhận>`, ví dụ `createDanTailGeometry`, `createMaoTailCurve`, `createThinHornCurve`.
- ngoài `sculptZodiac` chỉ export những gì test cần; không export trạng thái.

mọi geometry tạo trong module **must** đi qua `trackGeo`, nếu không sẽ rò rỉ khi chuyển màn hình. `castShadows` do mức chất lượng quyết định, module không tự bật.

vị trí file: 12 module nằm trong `src/mascots/<mascotid>.ts`, kiểu dùng chung trong `src/shared.ts` — đúng đường dẫn `'../shared.ts'` mà các module import. `src/shared.ts` giữ `ZODIAC_IDS`, `ZodiacId`, `ZodiacMaterials`, `ZodiacGeometries`, `EyeLayout`, `EarGroupRef`, `ZodiacSculptParams` và `ZodiacSculptFn`; đổi hợp đồng thì sửa ở đây trước, rồi mới sửa module. hợp đồng đã được kiểm bằng `tsc --noEmit --strict` trên cả 12 module.

## hiện thực trong repo

các module cảnh 3d đã có, đọc ngày 2026-12-20. cột "đường dẫn" là đường dẫn mà mã import, chưa phải cây `src/` cuối cùng (DEBT-007).

| module | vai trò | điểm cần biết |
| --- | --- | --- |
| `boardGeometry.ts` | nguồn duy nhất của hình học: 52 toạ độ ô trên lưới 15×15, `SEAT_THEMES`, `stablePads`, `finishCells` | `startTrackIndex` = 0, 13, 26, 39; `gateTrackIndex` = 51, 12, 25, 38; `finishCells` có đúng 6 ô, index 0 là nấc 1; `CLOCKWISE_SEATS = [3, 0, 1, 2]` |
| `boardModel.ts` | `createToyBoard` dựng mesh bàn và các pad | trả `BoardMeshHandle` để giải phóng |
| `diceModel.ts` | `create3DDice` dựng 1 hoặc 2 viên | trả `Dice3DHandle`; giá trị mặt lấy từ event, không từ animation |
| `materials.ts` | `createSceneMaterials`, kiểu `SceneMaterialLibrary` | thư viện vật liệu dùng chung cho quân, bàn, xúc xắc; không tạo vật liệu mới mỗi khung hình |
| `zodiacModels.ts` | chọn quân theo `CharacterId`: GLB trước, builder thủ tục sau, `classic` cuối | `ensureCharacterModelLoaded`, `ensureAllZodiacModelsLoaded`, `createCharacterPiece` |
| `zodiacGlbModels.ts` | nạp, gộp, chuẩn hoá và nhuộm màu 12 mô hình GLB | `ensureZodiacGlbLoaded`, `isZodiacGlbReady`, `createZodiacGlbPiece`, `normalizeZodiacTemplate`, `setZodiacAssetBase`, `disposeZodiacGlbCache` |
| `zodiac/shared.ts` | `buildZodiacPiece` dựng đế tiện, vòng cổ vàng, bóng tiếp đất, mắt có đốm sáng và biểu cảm theo ghế cho đường dự phòng thủ tục | 12 wrapper tại `zodiac/builders/<id>.ts` re-export `src/mascots/<id>.ts` |
| `clayEarthBootScene.ts` | cảnh boot đất sét, `mountClayEarthBootScene` | trả `BootSceneHandle`; 4 linh vật con giáp quay theo tiếp tuyến cục bộ quỹ đạo nghiêng (hiển thị ngay `classic`, nạp bất đồng bộ GLB/thủ tục kèm pop-in), đĩa sáng tiếp đất theo màu ghế, nghiêng vào cua, nhún phi và co giãn đất sét |
| `avatarSnapshotClient.ts` | ảnh chụp 3d của từng con giáp cho bộ chọn | tải `characterAvatarSnapshots.ts` theo nhu cầu, lớp cache duy nhất theo `seat:character`, tự xoá cache khi mất WebGL context hoặc gọi `disposeCharacterAvatarRig` |
| `ThreeBoardCanvas.tsx` | gốc của cảnh r3f | `SceneMode` gồm `BOOT`, `SHOWCASE`, `PLAYING`, `VICTORY`; nhận `legalMoves` và phát ý định lên trên, không tự quyết định luật |

màu ghế trong mã: `Đỏ`, `Xanh Lá`, `Vàng`, `Xanh Dương`, khớp bảng màu ở 10. bảng `BOARD_PALETTE` dùng tông đất nung, kem, mực navy và vàng — đây là bảng màu của cảnh, không phải token giao diện.

### mô hình `.glb`

12 file nằm trong `assets/zodiac/`, mỗi con giáp một file, đặt tên theo pinyin không dấu: `ty-chuot`, `suu-trau`, `dan-ho`, `mao-meo`, `thin-rong`, `ty-ran`, `ngo-ngua`, `mui-de`, `than-khi`, `dau-ga`, `tuat-cho`, `hoi-heo`.

`zodiacGlbModels.ts` nạp chúng:

| bước | làm gì |
| --- | --- |
| nạp | `GLTFLoader.loadAsync` một lần cho mỗi con, cache template, huỷ request trùng |
| gộp | gộp primitive theo vật liệu và theo bộ thuộc tính, áp ma trận thế giới vào hình học |
| chuẩn hoá | scale để cao đúng 1.0 (một ô), chân ở `y = 0`, tâm ở gốc |
| nhuộm | mỗi file có đúng một vật liệu `plastic_seat_N` đã nhuộm màu ghế lúc xuất; khi dựng quân cho ghế khác thì nhân bản vật liệu đó và đổi sang `SEAT_THEMES[seat].primary`, cache theo cặp (con giáp, ghế) |
| dự phòng | nạp lỗi hoặc chưa tải xong thì `zodiacModels` rơi về builder thủ tục (`src/scene/zodiac/shared.ts` + `builders/<id>.ts` re-export `src/mascots/<id>.ts`), rồi về ngựa đồ chơi `classic` (DEBT-005 đã đóng) |

hình học của template được chia sẻ giữa 16 quân, nên `dispose()` của một quân chỉ tháo khỏi cảnh, không giải phóng hình học; `disposeZodiacGlbCache()` mới giải phóng template và các vật liệu đã nhuộm.

số đo trên 12 file thật, sau khi gộp:

| con giáp | primitive gốc | mesh sau gộp | tam giác | dung lượng |
| --- | --- | --- | --- | --- |
| `ty` chuột | 12 | 5 | 5 328 | 125 kb |
| `suu` trâu | 18 | 5 | 10 900 | 243 kb |
| `dan` hổ | 21 | 8 | 6 548 | 151 kb |
| `mao` mèo | 23 | 8 | 7 792 | 206 kb |
| `thin` rồng | 14 | 5 | 6 036 | 134 kb |
| `ty_snake` rắn | 11 | 6 | 5 548 | 109 kb |
| `ngo` ngựa | 11 | 5 | 7 112 | 123 kb |
| `mui` dê | 20 | 10 | 9 372 | 200 kb |
| `than` khỉ | 19 | 7 | 10 544 | 228 kb |
| `dau` gà | 14 | 5 | 7 848 | 130 kb |
| `tuat` chó | 12 | 6 | 5 716 | 130 kb |
| `hoi` heo | 12 | 5 | 5 824 | 129 kb |

hai điều cần biết từ bảng này:

1. **dung lượng**: 5 file vượt ngân sách 150 kb (`suu` 243, `than` 228, `mao` 206, `mui` 200, `dan` 151). tổng 12 file là 1.9 mb, vẫn dưới trần 2 mb. muốn đạt ngân sách từng file thì phải qua gltf-transform, draco hoặc meshopt, và ktx2 cho hai texture nhúng trong `mui` và `tuat`.
2. **draw call**: sau khi gộp còn 5-10 mesh mỗi quân, tức 80-160 draw call cho 16 quân, cộng bàn và xúc xắc thì vượt ngân sách 80 ở 22. ghi thành risk-013; hướng xử lý là instancing theo ghế hoặc gộp tất cả về một vật liệu bằng vertex color cho 10 mô hình không có texture.

### ảnh boot

`BootScreen` dùng ba nguồn cho cùng một ảnh nền: `assets/boot-art-1080.avif`, `assets/boot-art-1080.webp` và một file `.jpg` dự phòng, đều lấy qua `import.meta.env.BASE_URL` để chạy đúng khi deploy dưới đường dẫn con của github pages.

## pipeline asset

| bước | công cụ | đầu vào | đầu ra |
| --- | --- | --- | --- |
| dựng mô hình | blender | mô hình gốc | `.glb` |
| tối ưu | gltf-transform (prune, dedupe, weld) | `.glb` | `.glb` gọn hơn |
| nén | draco cho geometry, ktx2 cho texture | `.glb` | `.glb` và `.ktx2` |
| đặt tên | hash nội dung | file | `ten-<hash>.glb` |
| phát hành | github pages | file | manifest asset |
| kiểm | test-perf-002 | bản build | số đo bundle, draw call, fps |

- tải trễ sau khi shell render; chỉ tải asset của màn hình hiện tại.
- precache toàn bộ 12 mô hình và âm thanh khi người dùng chọn "chơi offline".
- mọi asset **must** có giấy phép trong `assets.md` ở gốc repo; asset không rõ nguồn gốc không được phát hành.
- thư mục `key/` **must not** được deploy lên github pages.

### ngân sách asset

| hạng mục | ngân sách |
| --- | --- |
| shell (js, css, font) | ≤ 300 kb gzip |
| three.js và r3f, tải trễ | ≤ 400 kb gzip |
| mỗi mô hình linh vật | ≤ 150 kb |
| tổng 12 mô hình | ≤ 2 mb |
| texture | ≤ 1024², ktx2 |
| tam giác toàn cảnh | ≤ 150 k |

## animation và âm thanh

| hiệu ứng | thời lượng | ghi chú |
| --- | --- | --- |
| di chuyển quân | 220 ms mỗi ô, tối đa 1.2 s | đi theo đường, ease-in-out |
| xuất quân | 350 ms | từ chuồng ra ô xuất phát |
| bắt quân | 400 ms, thêm 300 ms particle | không làm gián đoạn lượt |
| hoàn tất | 600 ms | thu nhỏ và particle |
| chuyển lượt | 250 ms | không xoay nếu reduced motion |
| tung xúc xắc | 700 ms | kết quả lấy từ event |

- âm thanh: hiện dùng tổng hợp Web Audio trong `src/utils/sound.ts` (không cần tải file asset); có các hiệu ứng `diceRoll`, `diceLand`, `select`, `hop`, `deploy`, `kick`, `finishSlot`, `turnStart`, `noMoves`, `chatPing`, `victory`, `mascotChime`.
- âm thanh **must** tắt mặc định trên mobile cho đến khi người dùng chạm lần đầu (autoplay policy); trạng thái tắt tiếng lưu tại `localStorage` khoá `co_ca_ngua_muted`.
- `prefers-reduced-motion`: tắt particle, giảm 50% thời lượng, không zoom camera, dừng hiệu ứng nhún/co giãn linh vật ở màn boot.

## ngân sách hiệu năng

| chỉ số | mục tiêu | thiết bị đo |
| --- | --- | --- |
| khung hình mỗi giây | ≥ 30 fps đầy đủ hiệu ứng; ≥ 60 fps khi khoá camera và tắt bóng đổ | android tầm trung ở ma trận của 50; iphone 17 pro max ở 41 pc-002 |
| frame p95 | ≤ 33 ms (30 fps) | performance observer |
| draw call mỗi khung | ≤ 80, chưa đạt với 16 quân GLB (đo được 80-160 sau khi gộp vật liệu, xem risk-013) | `renderer.info.render.calls` |
| tam giác mỗi khung | ≤ 150 k | `renderer.info.render.triangles` |
| bộ nhớ gpu | ≤ 32 mb texture | `renderer.info.memory.textures` |
| bộ nhớ js | ≤ 150 mb | devtools |
| dung lượng tải ban đầu | shell ≤ 300 kb, 3d tải trễ ≤ 400 kb | `vite build` và lighthouse ci |
| tti trên 4g | ≤ 3 s | lighthouse ci |

suy giảm chất lượng:

- đo fps mỗi 3 giây; dưới 30 fps liên tục 3 giây thì tắt đổ bóng, hạ `dpr` xuống 1, giảm particle và báo cho người chơi.
- tắt render khi tab ẩn.
- không tạo object mới trong `useFrame`.

## thiết bị yếu

| mức chất lượng | thay đổi so với mức cao | điều kiện tự chọn |
| --- | --- | --- |
| cao | — | mặc định trên máy tính |
| vừa | tắt đổ bóng (`castShadows = false`), giảm particle | fps dưới 45 trong 10 giây đầu |
| thấp | như mức vừa, thêm hạ `dpr` xuống 1 và tắt hiệu ứng chuyển cảnh | fps dưới 30, hoặc người chơi tự chọn |

mức chất lượng do client chọn và lưu theo thiết bị; linh vật không tự quyết định vì module chỉ nhận `castShadows` từ ngoài.

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-cli-003 | khoá camera đưa camera về mặc định và chặn xoay, zoom | test-e2e-006 |
| req-cli-004 | đủ 12 linh vật, cùng một hợp đồng, không asset mô hình ngoài repo | test-unit-051 |
| req-cli-005 | mọi geometry tạo trong module linh vật đi qua `trackGeo` để giải phóng khi gỡ cảnh | test-unit-052 |
| req-cli-006 | draw call ≤ 80, tam giác ≤ 150 k, fps theo mục tiêu ở trên | test-perf-002 |

ngân sách bundle và mô hình là `req-ops-008` (01 `ac-28`).

### phần bản cũ không dùng

bản cũ của tài liệu client mô tả cảnh 3d khác. những điểm đã bị thay thế:

| bản cũ | bản hiện tại | lý do |
| --- | --- | --- |
| bốn preset `tactical`, `top`, `cinematic`, `focus`, cấm xoay tự do trên mobile | một preset cộng xoay và zoom tự do, có nút khoá | 01 `ac-07`: khoá là một hành động, không phải chế độ duy nhất |
| `safeCellMarkers` 8 ô an toàn | không có ô an toàn | 10 §2.1 và `req-rule-019` |
| ghế theo hệ fire/air/water/earth | ghế theo 12 con giáp | 01 §5.2 |
| mục tiêu 60 fps p95 ≤ 16.7 ms trên pixel 6 | ≥ 30 fps, ≥ 60 fps khi khoá camera | mobile tầm trung là mục tiêu, không phải máy cao cấp |
| payload ban đầu ≤ 2.5 mb | shell ≤ 300 kb, 3d ≤ 400 kb | chia tải, không gộp |
| post-processing bloom và ssao | không có trong v1.0 | chưa cần, tốn khung hình |
| asset tải từ r2 | asset tĩnh trên github pages | 32: chỉ một nơi lưu asset |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | điền 12 module linh vật, hợp đồng `ZodiacSculptFn`, quy ước đặt tên, pipeline, ba mức chất lượng | openhands |
| 2026-12-20 | chốt vị trí `src/mascots/` và `src/shared.ts`; ghi việc kiểm hợp đồng bằng `tsc --strict` | openhands |
| 2026-12-20 | thêm cảnh và render, quân instanced, xúc xắc, camera và khoá camera, bảng 12 mô hình, ngân sách asset, animation và âm thanh, suy giảm chất lượng, bốn yêu cầu | openhands |
| 2026-12-20 | thêm mục hiện thực trong repo: 8 module cảnh, 10 file `.glb` chưa được nạp, ảnh boot ba định dạng | openhands |
| 2026-12-20 | tích hợp 12 mô hình GLB: gộp theo vật liệu, chuẩn hoá về một ô, nhuộm theo ghế; bảng số đo thật; ghi risk-013 cho draw call | openhands |
| 2026-12-20 | bảng ngân sách hiệu năng trỏ tới thiết bị đo cụ thể thay vì "thiết bị tầm trung tham chiếu" | openhands |
| 2026-12-20 | ghi rõ bậc dự phòng builder chưa gọi được (DEBT-005); chỉ GLB và `classic` đang chạy | openhands |
| 2026-12-21 | cập nhật sau review code: đóng DEBT-005 (`buildZodiacPiece` + `zodiac/shared.ts` + `zodiac/builders/*` đã hoạt động), ghi nhận đế tiện/mắt có đốm sáng/biểu cảm theo ghế, 4 linh vật quỹ đạo ở `clayEarthBootScene.ts` và hệ thống âm thanh Web Audio `src/utils/sound.ts` | diaryofagianna |
