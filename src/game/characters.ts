import type { SeatIndex } from './boardGeometry.ts';

/**
 * Thứ tự 12 con giáp; giá trị cũng là `mascot id` và `zodiacid` trong state (xem 03, 22).
 * `ty` là Tý (chuột), `ty_snake` là Tỵ (rắn) — xem 22.
 */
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

/** `classic` là ngựa đồ chơi thủ tục, dùng làm phương án dự phòng và lựa chọn thứ 13. */
export type CharacterId = 'classic' | ZodiacId;

export const CHARACTER_IDS: readonly CharacterId[] = ['classic', ...ZODIAC_IDS];

export const DEFAULT_SEAT_CHARACTERS: Record<SeatIndex, CharacterId> = {
  0: 'ty',
  1: 'suu',
  2: 'dan',
  3: 'mao',
};

/** Biểu tượng 2D dùng cho HUD, nút chọn ghế và ảnh dự phòng khi chưa có ảnh 3D. */
export const CHARACTER_EMOJI: Record<CharacterId, string> = {
  classic: '🐴',
  ty: '🐭',
  suu: '🐮',
  dan: '🐯',
  mao: '🐱',
  thin: '🐲',
  ty_snake: '🐍',
  ngo: '🐎',
  mui: '🐐',
  than: '🐵',
  dau: '🐔',
  tuat: '🐶',
  hoi: '🐷',
};

export function isZodiacId(value: string): value is ZodiacId {
  return (ZODIAC_IDS as readonly string[]).includes(value);
}
