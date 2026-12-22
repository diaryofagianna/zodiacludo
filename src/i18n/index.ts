import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from '../game/characters.ts';
import type { SeatIndex } from '../game/boardGeometry.ts';
import { TURN_CAP, type BotDifficulty, type PlayerConfig, type SeatControl } from '../game/rules.ts';
import { en } from './locales/en.ts';
import { ru } from './locales/ru.ts';
import { vn } from './locales/vn.ts';
import type { GameLogEntry, I18nStrings, Lang } from './types.ts';

export * from './types.ts';
export { CHARACTER_NAMES, CHARACTER_TAGLINES, SEAT_NAMES, SEAT_SHORT } from './characters.ts';

export const I18N: Record<Lang, I18nStrings> = { vn, en, ru };

export function normalizeLang(value: string | null | undefined): Lang {
  if (value === 'en' || value === 'ru' || value === 'vn') return value;
  return 'vn';
}

/**
 * Tên mặc định theo ngôn ngữ ("Người chơi Đỏ", "Máy Đỏ", "Bạn (Đỏ)"…).
 * Dùng để biết khi nào có thể đổi tên hiển thị khi người chơi đổi ngôn ngữ
 * hoặc đổi kiểu điều khiển (người/máy).
 */
export function isDefaultPlayerName(seat: SeatIndex, name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  return Object.values(I18N).some((dict) => {
    const seatName = dict.seatNames[seat];
    return (
      trimmed === dict.defaultPlayerYou(seatName) ||
      trimmed === dict.defaultPlayerBot(seatName) ||
      trimmed === dict.defaultPlayerHuman(seatName)
    );
  });
}

/**
 * Tạo cấu hình 4 ghế mặc định theo ngôn ngữ: bạn (ghế 3) là người, ba ghế còn lại là bot.
 * Dùng cho ván đấu với AI / chơi nhanh và làm giá trị khởi tạo của LocalSetupScreen.
 */
export function createLocalizedPlayers(
  lang: Lang,
  characters: Record<SeatIndex, CharacterId> = DEFAULT_SEAT_CHARACTERS,
  customHumanName?: string,
  botDifficulty: BotDifficulty = 'smart'
): Record<SeatIndex, PlayerConfig> {
  const t = I18N[lang];
  const humanName =
    customHumanName && customHumanName.trim()
      ? customHumanName.trim()
      : t.defaultPlayerYou(t.seatNames[3]);
  return {
    3: {
      seat: 3,
      name: humanName,
      control: 'human' as SeatControl,
      character: characters[3],
      botDifficulty,
    },
    0: {
      seat: 0,
      name: t.defaultPlayerBot(t.seatNames[0]),
      control: 'bot' as SeatControl,
      character: characters[0],
      botDifficulty,
    },
    1: {
      seat: 1,
      name: t.defaultPlayerBot(t.seatNames[1]),
      control: 'bot' as SeatControl,
      character: characters[1],
      botDifficulty,
    },
    2: {
      seat: 2,
      name: t.defaultPlayerBot(t.seatNames[2]),
      control: 'bot' as SeatControl,
      character: characters[2],
      botDifficulty,
    },
  };
}

export function formatGameLog(lang: Lang, entry: GameLogEntry): string {
  const t = I18N[lang];
  const seat = t.seatNames[entry.seat];
  switch (entry.kind) {
    case 'roll':
      return `${seat}: ${t.replayEventRoll((entry.dice ?? []).join(' & '))}`;
    case 'deploy':
      return `${seat}: ${t.moveDeploy}`;
    case 'kick':
      return `${seat}: ${t.replayEventKick}`;
    case 'finish':
      return `${seat}: ${t.replayEventFinish}`;
    case 'skip':
      return `${seat}: ${t.replayEventSkip}`;
    case 'win':
      return `${seat}: ${t.replayEventWin}`;
    default:
      return `${seat}: ${t.moveTrack(entry.steps ?? 0)}`;
  }
}

