import * as THREE from 'three';

/** Thứ tự 12 con giáp; giá trị cũng là `mascot id` và `zodiacid` trong state (xem 03). */
export const ZODIAC_IDS = [
  'ty',
  'suu',
  'dan',
  'mao',
  'thin',
  'ty_snake',
  'ngo',
  'mui',
  'than',
  'dau',
  'tuat',
  'hoi',
] as const;

export type ZodiacId = (typeof ZODIAC_IDS)[number];

/** Kit vật liệu dùng chung. Tên `goat*` là tên cũ, giữ nguyên để không phải sửa cả 12 module (DEBT-003). */
export interface ZodiacMaterials {
  eyePupil: THREE.Material;
  bridleGold: THREE.Material;
  goatBeardCream: THREE.Material;
  goatHornBrown: THREE.Material;
  goatInnerEarTeal: THREE.Material;
  goatMuzzlePeach: THREE.Material;
  goatNoseDark: THREE.Material;
  goatRibbonRed: THREE.Material;
  seatMatte: THREE.Material[];
}

/** Kit hình học dùng chung, dựng một lần cho cả 12 con. */
export interface ZodiacGeometries {
  earGeo: THREE.BufferGeometry;
  snoutGeo: THREE.BufferGeometry;
  nostrilGeo: THREE.BufferGeometry;
  muzzleBridleGeo: THREE.BufferGeometry;
  maneTuftGeo: THREE.BufferGeometry;
}

export interface EyeLayout {
  distX: number;
  posZ: number;
  centerY?: number;
  scale?: number;
}

export interface EarGroupRef {
  mesh: THREE.Object3D;
  baseRotZ: number;
  side: number;
}

export interface ZodiacSculptParams {
  /** Nhóm chứa thân; mọi mesh của con giáp gắn vào đây. */
  bodyGroup: THREE.Group;
  /** Đầu dùng chung; mỗi con chỉ chỉnh `scale` và `position`. */
  head: THREE.Mesh;
  /** Vật liệu nhựa chính của linh vật. */
  plasticMat: THREE.Material;
  mats: ZodiacMaterials;
  geos: ZodiacGeometries;
  /** Do mức chất lượng quyết định; module không tự bật. */
  castShadows: boolean;
  /** Đăng ký geometry để giải phóng khi gỡ cảnh. Mọi geometry mới phải đi qua đây. */
  trackGeo: <T extends THREE.BufferGeometry>(geometry: T) => T;
  /** Như `trackGeo`, dành cho vật liệu tạo riêng trong module. */
  trackMat: <T extends THREE.Material>(material: T) => T;
  /** Tai dùng chung, xoay theo hướng nhìn. */
  earGroups: EarGroupRef[];
  /** Đặt vị trí mắt theo tỉ lệ đầu. */
  setEyeLayout: (layout: EyeLayout) => void;
}

export type ZodiacSculptFn = (params: ZodiacSculptParams) => void;
