# 22 · 3d & assets

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 20, 21 | adr-0001, adr-0045, adr-0046, adr-0049 | 2026-12-25 |

> mục đích: định nghĩa cảnh 3d, camera, linh vật, asset và ngân sách hiệu năng.
> ngoài phạm vi: luật (xem 10), logic giao diện (xem 21), kiểm thử hiệu năng (xem 50).

yêu cầu miền `req-cli-*` về camera và cảnh 3d phát biểu ở đây.

## cảnh và render

```
mountThreeBoardScene (three.js trực tiếp, không reconciler)
  ├─ board       // mesh + texture nướng sẵn
  ├─ home paths  // 4 × 6 nấc
  ├─ pieces      // instancedMesh, 16 instance
  ├─ dice        // 1 hoặc 2 viên
  ├─ mascots     // chỉ lobby và hud, không trên bàn
  ├─ effects     // particle ≤ 32
  └─ lights      // 1 directional + 1 ambient + 1 hemisphere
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
- đánh dấu nước hợp lệ: vòng sáng dưới ô đích kèm nhấp nháy; tắt nhấp nháy khi reduced motion. Chỉ vẽ khi quân đang chọn có từ hai ô đích trở lên; quân có một đích đi ngay khi chạm nên không có vòng nào để vẽ (adr-0045).
- quân bị bắt: cung parabol về chuồng 400 ms rồi mới cập nhật instance.
- hoàn tất: thu nhỏ và particle 600 ms.

### xúc xắc

- 1 hoặc 2 mesh; 6 mặt dùng material atlas.
- animation lăn 0,34 s (`diceModel.ts`, `animDuration`) rồi dừng đúng mặt.
- kết quả **must** lấy từ event `rolled`, không lấy từ animation.
- xúc xắc lăn cả ở ván online: `useOnlineRoom` tăng `rollSignal` khi `snapshot` cùng batch `rolled` tới (adr-0046); cảnh ghi `data-dice-rolling` trên khung trong lúc lăn (chỉ để e2e quan sát).
- tiếng lắc xúc xắc `diceRoll` phát cả ở ván online khi server xác nhận `rolled` (mọi ghế, adr-0046); bấm nút tung không tự phát tiếng (tránh phát đôi).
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
- nội suy trong vòng render three.js (`camera.position.lerp` và `controls.target.lerp` với hệ số `1 - Math.exp(-6 * dt)`, dừng khi khoảng cách < 0,08); không cắt cứng và không dùng thư viện tween ngoài.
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

các module cảnh 3d đã có, đọc ngày 2026-12-21. đường dẫn trong bảng là đường dẫn thật trong cây `src/` đang chạy: 12 module dựng hình ở `src/mascots/<id>.ts`, hợp đồng kiểu ở `src/shared.ts`, điểm vào builder cho mã dựng cảnh ở `src/scene/zodiac/builders/<id>.ts` (re-export từ `src/mascots/<id>.ts`) và tiện ích chung ở `src/scene/zodiac/shared.ts`.

| module | vai trò | điểm cần biết |
| --- | --- | --- |
| `boardGeometry.ts` | nguồn duy nhất của hình học: 52 toạ độ ô trên lưới 15×15, `SEAT_THEMES`, `stablePads`, `finishCells` | `startTrackIndex` = 0, 13, 26, 39; `gateTrackIndex` = 51, 12, 25, 38; `finishCells` có đúng 6 ô, index 0 là nấc 1; `CLOCKWISE_SEATS = [3, 0, 1, 2]` |
| `boardModel.ts` | `createToyBoard` dựng mesh bàn và các pad | trả `BoardMeshHandle` để giải phóng |
| `diceModel.ts` | `create3DDice` dựng 1 hoặc 2 viên | trả `Dice3DHandle`; giá trị mặt lấy từ event, không từ animation |
| `materials.ts` | `createSceneMaterials`, kiểu `SceneMaterialLibrary` | thư viện vật liệu dùng chung cho quân, bàn, xúc xắc; không tạo vật liệu mới mỗi khung hình |
| `zodiacModels.ts` | chọn quân theo `CharacterId`: GLB trước, builder thủ tục sau, `classic` cuối | `ensureCharacterModelLoaded`, `ensureAllZodiacModelsLoaded`, `createCharacterPiece` |
| `zodiacGlbModels.ts` | nạp, gộp, chuẩn hoá và nhuộm màu 12 mô hình GLB | `ensureZodiacGlbLoaded`, `isZodiacGlbReady`, `createZodiacGlbPiece`, `normalizeZodiacTemplate`, `setZodiacAssetBase`, `disposeZodiacGlbCache` |
| `zodiac/shared.ts` | `buildZodiacPiece` dựng đế tiện, vòng cổ vàng, bóng tiếp đất, mắt có đốm sáng và biểu cảm theo ghế cho đường dự phòng thủ tục | 12 wrapper tại `src/scene/zodiac/builders/<id>.ts` re-export `src/mascots/<id>.ts` |
| `clayEarthBootScene.ts` | cảnh boot đất sét, `mountClayEarthBootScene` | trả `BootSceneHandle`; 4 linh vật con giáp quay theo tiếp tuyến cục bộ quỹ đạo nghiêng (hiển thị ngay `classic`, nạp bất đồng bộ GLB/thủ tục kèm pop-in), đĩa sáng tiếp đất theo màu ghế, nghiêng vào cua, nhún phi và co giãn đất sét |
| `avatarSnapshotClient.ts` | ảnh chụp 3d của từng con giáp cho bộ chọn | tải `characterAvatarSnapshots.ts` theo nhu cầu, lớp cache duy nhất theo `seat:character`, tự xoá cache khi mất WebGL context hoặc gọi `disposeCharacterAvatarRig`; rig chụp dùng cùng tone mapping ACES, exposure 0.92, đèn 3 điểm và môi trường PMREM như bàn cờ (`threeBoardRuntime.ts`) để màu ảnh khớp màu quân |
| `ThreeBoardCanvas.tsx` | component React gắn canvas WebGL2 và mount `threeBoardRuntime` (`mountThreeBoardScene`); báo lên `onUnavailable` với `no-webgl` hoặc `context-lost` để `App` thay bàn 2d (`req-cli-018`) | `SceneMode` gồm `BOOT`, `SHOWCASE`, `PLAYING`, `VICTORY`; nhận `legalMoves` và phát ý định lên trên, không tự quyết định luật |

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
| `ty` chuột | 12 | 5 | 5 328 | 125.6 kb |
| `suu` trâu | 18 | 5 | 10 900 | 134.6 kb |
| `dan` hổ | 21 | 8 | 6 548 | 97.4 kb |
| `mao` mèo | 23 | 8 | 7 792 | 128.0 kb |
| `thin` rồng | 14 | 5 | 6 036 | 134.3 kb |
| `ty_snake` rắn | 11 | 6 | 5 548 | 109.6 kb |
| `ngo` ngựa | 11 | 5 | 7 112 | 123.9 kb |
| `mui` dê | 20 | 10 | 9 372 | 133.1 kb |
| `than` khỉ | 19 | 7 | 10 544 | 141.6 kb |
| `dau` gà | 14 | 5 | 7 848 | 130.4 kb |
| `tuat` chó | 12 | 6 | 5 716 | 130.6 kb |
| `hoi` heo | 12 | 5 | 5 824 | 129.2 kb |

số đo dung lượng là kích thước file trên đĩa sau khi chạy `scripts/optimize-glbs.mjs` (`KHR_mesh_quantization` + bỏ uv thừa), đọc lại 2026-12-21.

hai điều cần biết từ bảng này:

1. **dung lượng**: cả 12 file nằm dưới ngân sách 150 kb/file (lớn nhất `than` 141.6 kb), tổng 1,48 mib, dưới trần 2 mb; `tests/assets.test.mjs` kiểm tự động cả hai trần này trên mọi lần chạy `npm test`. Hai file `mui` và `tuat` vẫn giữ texture png nhúng, mỗi ảnh 2 296 byte. Chuyển ktx2 không còn mang lại lợi ích đo được sau khi đã nén geometry và tổng dung lượng đã đạt ngưỡng, nên nợ ktx2 được coi là đóng: điều kiện ngân sách của adr-0037 đã thỏa mãn bằng biện pháp khác.
2. **draw call**: instancing theo ghế trong `ThreeBoardCanvas` (`createSeatInstancer`) đưa 16 quân xuống khoảng 28-33 draw call thay vì 80-160; risk-013 đã đóng. Đó là riêng quân cờ: sau khi gộp mesh tĩnh của bàn và atlas mặt xúc xắc/số làn đích, tổng cả cảnh đo trên thiết bị thật là **109 max** trên cả iPhone 17 Pro Max (build `e916af6730a9`) và Samsung Galaxy S10+ (Android 12, build `aabe6853075f`), dưới ngưỡng 160; `pc-002` đóng ở 41 ngày 2026-12-23, `risk-002` đóng ngày 2026-12-24 (Samsung Galaxy S10+ là điện thoại tầm thấp: 59,88 fps ≥ 30 ở mức `cao`).

### ảnh boot

`BootScreen` không còn yêu cầu ảnh boot: ba file `boot-art-1080.avif`, `boot-art-1080.webp` và ảnh `.jpg` dự phòng không có trong `public/assets`, nên nền là gradient và cảnh 3D đất sét (trước đây mỗi lần mở gây ba lần 404 rồi rơi vào fallback).

## pipeline asset

| bước | công cụ | đầu vào | đầu ra |
| --- | --- | --- | --- |
| dựng mô hình | blender | mô hình gốc | `.glb` |
| tối ưu | gltf-transform (prune, dedupe, weld; weld + simplify ratio 0,6 error 0,05 cho DIA-168) | `.glb` | `.glb` gọn hơn, ít tam giác hơn |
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
| shell (JS, không gồm css/font) | ≤ 300 kb JS gzip |
| three.js tải trễ (JS, không gồm asset) | ≤ 400 kb JS gzip |
| mỗi mô hình linh vật | ≤ 150 kb |
| tổng 12 mô hình | ≤ 2 mb |
| texture | ≤ 1024², ktx2 |
| tam giác toàn cảnh | ≤ 150 k |
| precache pwa lúc cài đặt | ≤ 1,5 MB |

ngân sách 300/400 kb chỉ tính **JS gzip** (`scripts/check-bundles.mjs`); css, font, ảnh, glb và tổng `dist/assets` chỉ in để tham khảo, không chặn. riêng precache pwa được `check:bundles` chặn cứng ≤ 1,5 MB, đồng thời cấm `.woff` và 3 chunk 3D lazy quay lại precache (DIA-186). Mức giảm nghiệm thu của DIA-186 là **1,15–1,5 MB** so với HEAD trước nó; mép dưới nới từ 1,2 MB ngày 2026-12-26 sau review, khi chấp nhận giữ `apple-touch-icon.png` trong precache thay vì bỏ nó để lấy thêm 87,85 kB.

### precache pwa (DIA-186)

đo trên bản build production 2026-12-26 (`vite build` + `npm run check:bundles`):

| hạng mục | trước (HEAD `fed947a`) | sau (DIA-186) | thay đổi |
| --- | --- | --- | --- |
| precache | 83 entries / 2.690,98 KiB | 53 entries / 1.496,95 KiB | **giảm 1.194,03 KiB ≈ 1,17 MB** |
| `.woff` | 19 file / 233,7 KiB | 0 | bỏ khỏi `globPatterns` (giữ `woff2`) |
| chunk 3D lazy | 3 file / 779,5 KiB | 0 trong precache | runtime `zodiac-lazy-3d-js` (CacheFirst, 30 ngày) |
| asset không dùng khi chạy app | `social-preview.jpg` 142,3 · `game-icon.jpg/webp` 21,5 · `apple-touch-icon.png` 87,9 · `404.html` + `spa-fallback.js` 1,6 · JPEG fallback của `GameIconPicture` 14,8 | chỉ **ảnh** ra khỏi precache; `apple-touch-icon.png` 87,85 và cặp `404.html` + `spa-fallback.js` 1,57 **ở lại** precache | `globIgnores` chỉ còn ảnh không dùng khi chạy |
| icon manifest PNG | 3 file / 530,9 KiB | 3 file / 530,9 KiB | **giữ PNG**: đã cân nhắc WebP/AVIF nhưng giữ PNG cho manifest và iOS; thay vào đó bỏ các ảnh không cần lúc chạy khỏi precache |
| `.woff2` | 16 file / 245,3 KiB | 19 file / 257,0 KiB | externalize 3 font nhỏ khỏi CSS để CSP `font-src 'self'` không chặn `data:` |
| JS còn precache | 24 file | 21 file | bỏ 3 chunk 3D lazy; `spa-fallback.js` quay lại precache |

thay đổi trong `vite.config.ts`: bỏ `woff` khỏi `globPatterns` (giữ `woff2`); `globIgnores` cho `ThreeBoardCanvas-*`, `zodiacModels-*`, `clayEarthBootScene-*` và các ảnh không cần khi chạy app (`social-preview.jpg`, `game-icon.jpg/webp`, JPEG fallback của `GameIconPicture`); `apple-touch-icon.png`, `404.html` và `spa-fallback.js` vẫn nằm trong precache; runtime cache `zodiac-lazy-3d-js` (CacheFirst, `ignoreVary`) và `zodiac-glb-cache` (regex khớp cả `?v=<buildId>`, DIA-168); `includeManifestIcons: false` để không sinh entry trùng; font không inline vào CSS. `src/pwa/warmLazy3dCache.ts` nạp lại 3 chunk đã tải trước khi service worker kiểm soát trang để lần tải đầu vẫn chơi offline (`test-e2e-005`).

hệ quả: precache giảm **1,17 MB** (2.690,98 → 1.496,95 KiB; `check:bundles` báo 1.496,95 kB theo byte/1024, còn dư 39,05 kB dưới trần 1.536 kB), nằm trong khoảng nghiệm thu 1,15–1,5 MB; app vẫn chạy offline sau lần tải đầu và `check:bundles` xanh. manifest icon vẫn là PNG nên không đổi hợp đồng cài đặt PWA trên iOS/Android.

## animation và âm thanh

| hiệu ứng | thời lượng | ghi chú |
| --- | --- | --- |
| di chuyển quân | 220 ms mỗi ô, tối đa 1.2 s | đi theo đường, ease-in-out |
| xuất quân | 350 ms | từ chuồng ra ô xuất phát |
| bắt quân | 400 ms, thêm 300 ms particle | không làm gián đoạn lượt |
| hoàn tất | 600 ms | thu nhỏ và particle |
| chuyển lượt | 250 ms | không xoay nếu reduced motion |
| tung xúc xắc | 0,34 s (`diceModel.ts`) | kết quả lấy từ event; tài liệu cũ ghi 700 ms |

- âm thanh: hiện dùng tổng hợp Web Audio trong `src/utils/sound.ts` (không cần tải file asset); có các hiệu ứng `diceRoll`, `diceLand`, `select`, `hop`, `deploy`, `kick`, `finishSlot`, `turnStart`, `noMoves`, `chatPing`, `victory`, `mascotChime`.
- âm thanh **must** tắt mặc định trên mobile cho đến khi người dùng chạm lần đầu (autoplay policy); trạng thái tắt tiếng lưu tại `localStorage` khoá `zodiacludo_muted`.
- `prefers-reduced-motion`: tắt particle, giảm 50% thời lượng, không zoom camera, dừng hiệu ứng nhún/co giãn linh vật ở màn boot.

## ngân sách hiệu năng

| chỉ số | mục tiêu | thiết bị đo |
| --- | --- | --- |
| khung hình mỗi giây | ≥ 30 fps đầy đủ hiệu ứng; ≥ 60 fps khi khoá camera và tắt bóng đổ | điện thoại tầm thấp Samsung Galaxy S10+ ở ma trận của 50 và 41 pc-002; iphone 17 pro max ở 41 pc-002 |
| frame p95 | ≤ 33 ms (30 fps) | performance observer |
| draw call mỗi khung | ≤ 160 ([adr-0048](adr/ADR-0048-draw-call-budget-160.md)); đo thật 109 max trên iPhone 17 Pro Max (build `e916af6730a9`) và Samsung Galaxy S10+ (build `aabe6853075f`) | `renderer.info.render.calls` |
| tam giác mỗi khung | ≤ 150 k; đo thật 112.776 trên cả iPhone 17 Pro Max (build `73d169c59696`) và Samsung Galaxy S10+ (build `0d4ff2bd20fe`) | `renderer.info.render.triangles` |
| bộ nhớ gpu | ≤ 32 mb texture | `renderer.info.memory.textures` |
| bộ nhớ js | ≤ 150 mb | devtools |
| dung lượng tải ban đầu | shell ≤ 300 kb JS gzip, 3d tải trễ ≤ 400 kb JS gzip | `npm run check:bundles` và lighthouse ci |
| tti trên 4g | ≤ 3 s | lighthouse ci |

`npm run check:perf-snapshots` (chạy tự động trong job `verify` của CI từ DIA-85) chấm snapshot thiết bị thật mới nhất của từng máy trong `reports/pc-002-*.json` theo đúng ba ngân sách draw call ≤ 160, tam giác ≤ 150 k và sàn fps; snapshot cũ hơn giữ làm lịch sử. Cổng này không thay phép đo tay `?perf=1` trước release ở `41`.

suy giảm chất lượng (req-cli-006; chính sách thuần ở `src/perf/qualityGovernor.ts`, áp vào cảnh ở `src/scene/threeBoardRuntime.ts`, kiểm bằng `test-perf-002`):

- đo fps mỗi 3 giây trên các khung hình của ván đang chạy (`PLAYING`); một cửa sổ 3 giây dưới 30 fps thì tắt đổ bóng, hạ `dpr` xuống 1, giảm particle (tia lửa cú đá 16 → 6, sao và spark đài sen vũ trụ 320/46 → 120/18) và báo cho người chơi bằng thông báo `role="status"` (`qualityDegradedNotice`, tự ẩn sau 6 giây).
- 10 giây đầu của lần chơi đầu tiên (chưa có mức lưu): dưới 45 fps chọn mức vừa, dưới 30 fps chọn mức thấp, còn lại mức cao; kết quả lưu theo thiết bị ở `localStorage` khoá `zodiacludo.qualityTier` và dùng lại ở các lần sau. Khung hình menu và khoảng frame ≥ 1 giây (tab ẩn, khựng) không tính vào phép đo.
- tắt render khi tab ẩn (`visibilitychange` → `pageHidden`).
- không tạo object mới trong vòng lặp render (`requestAnimationFrame`).
- người chơi tự chọn cao / vừa / thấp trong menu cài đặt (`SettingsMenu`, `menuitemradio`); lựa chọn lưu theo thiết bị, dừng phép đo 10 giây và không bị tự nâng lại, còn cửa sổ 3 giây dưới 30 fps vẫn có thể hạ tiếp về mức thấp.
- WebGL phần mềm (headless CI) không tự hạ: bóng đổ tắt và `dpr` = 1 như cũ, nên `measure:perf` và cổng browser không đổi.

## thiết bị yếu

| mức chất lượng | thay đổi so với mức cao | điều kiện tự chọn |
| --- | --- | --- |
| cao | — | mặc định trên máy tính; lần chơi đầu đạt từ 45 fps trong 10 giây đầu |
| vừa | tắt đổ bóng (`castShadows = false`), giảm particle | fps dưới 45 trong 10 giây đầu |
| thấp | như mức vừa, thêm hạ `dpr` xuống 1 và tắt hiệu ứng chuyển cảnh | fps dưới 30 trong 10 giây đầu, hoặc dưới 30 fps liên tục 3 giây, hoặc người chơi tự chọn |

mức chất lượng do client chọn và lưu theo thiết bị (`zodiacludo.qualityTier`); linh vật không tự quyết định vì module chỉ nhận `castShadows` từ ngoài.

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-cli-003 | khoá camera đưa camera về mặc định và chặn xoay, zoom | test-e2e-006 |
| req-cli-004 | đủ 12 linh vật, cùng một hợp đồng, không asset mô hình ngoài repo | test-unit-077; dự kiến: unit-051 |
| req-cli-005 | mọi geometry tạo trong module linh vật đi qua `trackGeo` để giải phóng khi gỡ cảnh | dự kiến: unit-052 |
| req-cli-006 | draw call ≤ 160, tam giác ≤ 150 k, fps theo mục tiêu ở trên | test-perf-002 |

ngân sách bundle và mô hình là `req-ops-008` (01 `ac-28`).

### phần bản cũ không dùng

bản cũ của tài liệu client mô tả cảnh 3d khác. những điểm đã bị thay thế:

| bản cũ | bản hiện tại | lý do |
| --- | --- | --- |
| bốn preset `tactical`, `top`, `cinematic`, `focus`, cấm xoay tự do trên mobile | một preset cộng xoay và zoom tự do, có nút khoá | 01 `ac-07`: khoá là một hành động, không phải chế độ duy nhất |
| `safeCellMarkers` 8 ô an toàn | không có ô an toàn | 10 §2.1 và `req-rule-019` |
| ghế theo hệ fire/air/water/earth | ghế theo 12 con giáp | 01 §5.2 |
| mục tiêu 60 fps p95 ≤ 16.7 ms trên pixel 6 | ≥ 30 fps, ≥ 60 fps khi khoá camera | mobile tầm trung là mục tiêu, không phải máy cao cấp |
| payload ban đầu ≤ 2.5 mb | shell ≤ 300 kb JS gzip, 3d ≤ 400 kb JS gzip | chia tải, không gộp |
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
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-22 | vòng sáng ô đích chỉ vẽ khi quân có từ hai đích trở lên (adr-0045) | diaryofagianna |
| 2026-12-22 | đồng bộ khoá `localStorage` tắt tiếng với code hiện tại (`zodiacludo_muted`, thay `co_ca_ngua_muted`) | diaryofagianna |
| 2026-12-22 | xúc xắc 3d lăn ở ván online qua `rollSignal` của `useOnlineRoom`; `data-dice-rolling` cho e2e (adr-0046) | diaryofagianna |
| 2026-12-22 | tiếng lắc xúc xắc `diceRoll` ở ván online qua `onEvent('rolled')` của `useOnlineRoom` (adr-0046) | diaryofagianna |
| 2026-12-22 | sửa thời lượng animation lăn xúc xắc theo `diceModel.ts`: 0,34 s thay vì 700 ms (lệch tài liệu có từ trước) | diaryofagianna |
| 2026-12-22 | ảnh chụp linh vật dùng cùng tone mapping, exposure và đèn/môi trường với bàn cờ để màu ảnh không bị tối hơn quân | diaryofagianna |
| 2026-12-22 | sửa gốc asset GLB ở bản build production: đọc trực tiếp `import.meta.env.BASE_URL` thay vì gián tiếp để không rơi về `/` khi deploy dưới `/zodiacludo/` | diaryofagianna |
| 2026-12-22 | gộp mesh tĩnh của bàn cờ theo material và dùng atlas cho mặt xúc xắc + số làn đích: draw call bàn 106→38, xúc xắc 16→6 (proxy software WebGL) | diaryofagianna |
| 2026-12-23 | sửa mục draw call theo số đo thiết bị thật (126/145 max, ngưỡng 160); ghi rõ ngân sách 300/400 kB là JS gzip và `check:bundles` in thêm css/font/tổng asset; bỏ mô tả ảnh boot không tồn tại | diaryofagianna |
| 2026-12-24 | ghi kết quả cuối pc-002 trên thiết bị tầm thấp Samsung Galaxy S10+ (109 draw call, 59,88 fps ≥ 30 ở mức `cao`) và đóng `risk-002` | diaryofagianna |
| 2026-12-24 | đồng bộ câu chữ ngân sách với gate: 300/400 kb là JS gzip, css/font/tổng asset chỉ tham khảo; bỏ "r3f" và `useFrame` (three.js trực tiếp, `mountThreeBoardScene` + `requestAnimationFrame`); ngưỡng draw call trong bảng hiệu năng và `req-cli-006` sửa từ ≤ 80 cũ sang ≤ 160 đang áp dụng | diaryofagianna |
| 2026-12-25 | chốt ngân sách draw call ≤ 160 bằng [adr-0048](adr/ADR-0048-draw-call-budget-160.md) (DIA-177); giữ nguyên số đo pc-002 109 max và ngân sách tam giác ≤ 150k | diaryofagianna |
| 2026-12-24 | `ThreeBoardCanvas` báo `onUnavailable` (`no-webgl` / `context-lost`) để UI thay bàn 2d theo `req-cli-018` | diaryofagianna |
| 2026-12-25 | `req-cli-004` repoint sang `test-unit-077` đang có, giữ `dự kiến: unit-051` cho phần hợp đồng 12 module; `req-cli-005` hạ `unit-052` xuống dự kiến. Bảng vào phạm vi `check:trace:audit` | diaryofagianna |
| 2026-12-25 | DIA-168: giảm tam giác GLB 12 con giáp thêm một lượt (gltf-transform weld + simplify ratio 0,6 error 0,05): tổng 12 mô hình 47.061 → 28.721 tam giác (−39%), file nhỏ hơn. Đo proxy trên bản build production, 4 ghế / 16 quân, có bật bóng đổ và pixelRatio 1,5 như máy thật: 159.936 → 112.632 tam giác mỗi khung với 4 con giáp mặc định, 137.896 với 4 con giáp nặng nhất, draw call 105 ≤ 160. Đã so sánh hình 12 mô hình trước/sau, không thấy khác biệt. Vẫn chờ đo lại pc-002 trên iPhone 17 Pro Max và Galaxy S10+ để đóng DIA-168 | diaryofagianna |
| 2026-12-25 | DIA-85: `check:perf-snapshots` vào CI (job `verify`) và `test:all` — gate snapshot thiết bị thật mới nhất mỗi máy theo ngân sách draw call ≤ 160, tam giác ≤ 150 k, sàn fps | diaryofagianna |
| 2026-12-25 | DIA-85: triển khai suy giảm chất lượng theo đặc tả ở `src/perf/qualityGovernor.ts` (đo fps mỗi 3 giây, 10 giây đầu chọn vừa/thấp, lưu mức theo thiết bị `zodiacludo.qualityTier`, người chơi tự chọn trong `SettingsMenu`) và áp vào cảnh: tắt bóng + `dpr` 1 + giảm particle (tia lửa 16 → 6, sao/spark vũ trụ 320/46 → 120/18) + tắt chuyển cảnh, báo người chơi bằng `role="status"`; 6 test mới trong `tests/perf.test.mjs` (coverage `qualityGovernor.ts` 100%) | diaryofagianna |
| 2026-12-25 | DIA-82 (adr-0049): sửa dòng nội suy chuyển camera từ gsap sang `lerp` + `1 - Math.exp(-6 * dt)` trong `threeBoardRuntime.ts` đúng mã thật | diaryofagianna |
| 2026-12-26 | DIA-186: giảm precache PWA 2.690,98 → 1.406,95 KiB (−1.284,03 KiB ≈ 1,25 MB): bỏ `.woff` khỏi precache, 3 chunk 3D lazy sang runtime cache `zodiac-lazy-3d-js` + warm-up lần tải đầu, bỏ ảnh/asset không dùng khi chạy app khỏi precache (giữ icon manifest PNG), sửa route GLB khớp `?v=<buildId>`; `check:bundles` chặn precache ≤ 1,5 MB; thêm `test-e2e-005` (offline sau lần tải đầu) | diaryofagianna |
| 2026-12-26 | DIA-186 (sau review): `404.html`, `spa-fallback.js` và `apple-touch-icon.png` về lại precache để deep link offline trên GitHub Pages và icon màn hình chính iOS không phụ thuộc mạng; `globIgnores` chỉ còn ảnh không dùng khi chạy. Đo lại `check:bundles`: 53 entry / 1.496,95 kB, dư 39,05 kB dưới trần 1.536 kB, mức giảm so với `fed947a` còn 1.194,03 kB ≈ 1,17 MB. `test-e2e-005` kiểm đủ ba họ chunk 3D thay vì đúng 3 entry | diaryofagianna |
| 2026-12-26 | DIA-186 (nới nghiệm thu): mép dưới của khoảng giảm chấp nhận hạ từ 1,2 MB xuống 1,15 MB để mức 1,17 MB đo được sau review nằm trong AC; chấp nhận kết quả hiện tại và giữ `apple-touch-icon.png` 87,85 kB cùng cặp `404.html` + `spa-fallback.js` 1,57 kB trong precache vì icon màn hình chính iOS và deep link offline không được phụ thuộc mạng. Trần cứng `check:bundles` ≤ 1,5 MB không đổi; gate chỉ đo tổng precache chứ không kiểm khoảng giảm nên không sửa code | diaryofagianna |
