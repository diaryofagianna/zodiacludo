import type { SeatIndex } from '../game/boardGeometry.ts';
import { ZODIAC_IDS, type CharacterId, type ZodiacId } from '../game/characters.ts';
import type { SceneMaterialLibrary } from './materials.ts';
import {
  createToyHorse,
  type HorseMeshHandle,
  type HorseSharedGeometries,
} from './horseModel.ts';
import { buildZodiacPiece, type ZodiacSculptFn } from './zodiac/shared.ts';
import {
  createZodiacGlbPiece,
  ensureZodiacGlbLoaded,
  isZodiacGlbReady,
} from './zodiacGlbModels.ts';

const builderCache = new Map<ZodiacId, ZodiacSculptFn>();
const inflightLoads = new Map<ZodiacId, Promise<void>>();

const ZODIAC_LOADERS: Record<ZodiacId, () => Promise<{ sculptZodiac: ZodiacSculptFn }>> = {
  ty: () => import('./zodiac/builders/ty.ts'),
  suu: () => import('./zodiac/builders/suu.ts'),
  dan: () => import('./zodiac/builders/dan.ts'),
  mao: () => import('./zodiac/builders/mao.ts'),
  thin: () => import('./zodiac/builders/thin.ts'),
  ty_snake: () => import('./zodiac/builders/ty_snake.ts'),
  ngo: () => import('./zodiac/builders/ngo.ts'),
  mui: () => import('./zodiac/builders/mui.ts'),
  than: () => import('./zodiac/builders/than.ts'),
  dau: () => import('./zodiac/builders/dau.ts'),
  tuat: () => import('./zodiac/builders/tuat.ts'),
  hoi: () => import('./zodiac/builders/hoi.ts'),
};

export function isCharacterModelReady(character: CharacterId): boolean {
  return isZodiacGlbReady(character) || builderCache.has(character);
}

export async function ensureCharacterModelLoaded(character: CharacterId): Promise<void> {
  if (builderCache.has(character)) return;
  const existing = inflightLoads.get(character);
  if (existing) return existing;

  const promise = ensureZodiacGlbLoaded(character)
    .catch(() => false)
    .then(async (loaded) => {
      if (loaded) return;
      // mô hình GLB hỏng hoặc thiếu: rơi về builder thủ tục đã có sẵn trong bundle
      try {
        const mod = await ZODIAC_LOADERS[character]();
        builderCache.set(character, mod.sculptZodiac);
      } catch (error) {
        console.warn(`[zodiac] không nạp được builder thủ tục cho ${character}`, error);
      }
    })
    .finally(() => {
      inflightLoads.delete(character);
    });
  inflightLoads.set(character, promise);
  return promise;
}

export async function ensureCharactersLoaded(characters: readonly CharacterId[]): Promise<void> {
  const unique = Array.from(new Set(characters));
  await Promise.allSettled(unique.map((ch) => ensureCharacterModelLoaded(ch)));
}

export async function ensureAllZodiacModelsLoaded(): Promise<void> {
  await Promise.allSettled(ZODIAC_IDS.map((id) => ensureCharacterModelLoaded(id)));
}

/**
 * Create any of the 12 Chinese/Vietnamese Zodiac toy figurines.
 *
 * Thứ tự ưu tiên: mô hình GLB trong `assets/zodiac/`; nếu chưa nạp xong hoặc nạp lỗi
 * thì builder thủ tục (chunk riêng); nếu cả hai chưa sẵn sàng thì dùng hình tạm nội bộ
 * để cảnh không bao giờ trống trong lúc tải.
 */
export function createCharacterPiece(
  character: CharacterId,
  seat: SeatIndex,
  horseId: number,
  mats: SceneMaterialLibrary,
  geos: HorseSharedGeometries,
  castShadows: boolean
): HorseMeshHandle {
  const glbPiece = createZodiacGlbPiece(character, seat, horseId, mats, geos, castShadows);
  if (glbPiece) return glbPiece;
  const sculptFn = builderCache.get(character);
  if (!sculptFn) {
    return createToyHorse(seat, horseId, mats, geos, castShadows);
  }
  return buildZodiacPiece(character, seat, horseId, mats, geos, castShadows, sculptFn);
}
