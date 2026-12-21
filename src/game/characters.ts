import type { SeatIndex } from './boardGeometry.ts';

export type ZodiacId =
  | 'ty'
  | 'suu'
  | 'dan'
  | 'mao'
  | 'thin'
  | 'ty_snake'
  | 'ngo'
  | 'mui'
  | 'than'
  | 'dau'
  | 'tuat'
  | 'hoi';

export type CharacterId = ZodiacId;

export const ZODIAC_IDS: readonly ZodiacId[] = [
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

export const CHARACTER_IDS: readonly CharacterId[] = [...ZODIAC_IDS] as const;

export const DEFAULT_SEAT_CHARACTERS: Record<SeatIndex, CharacterId> = {
  3: 'thin', // Xanh Dương -> Rồng (Thìn)
  2: 'mao',  // Vàng -> Mèo (Mão)
  0: 'dan',  // Đỏ -> Hổ (Dần)
  1: 'mui',  // Xanh Lá -> Dê (Mùi)
};

const STORAGE_KEY = 'zodiacludo_characters';

export function isCharacterId(val: unknown): val is CharacterId {
  return typeof val === 'string' && (CHARACTER_IDS as readonly string[]).includes(val);
}

export function readStoredCharacters(): Record<SeatIndex, CharacterId> {
  const result: Record<SeatIndex, CharacterId> = { ...DEFAULT_SEAT_CHARACTERS };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return result;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return result;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return result;
    ([0, 1, 2, 3] as SeatIndex[]).forEach((seat) => {
      const candidate = parsed[String(seat)];
      if (isCharacterId(candidate)) {
        result[seat] = candidate;
      }
    });
    return result;
  } catch {
    return result;
  }
}

export function writeStoredCharacters(chars: Record<SeatIndex, CharacterId>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(chars));
  } catch {
    // Ignore storage errors
  }
}
