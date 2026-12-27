import React, { useMemo } from 'react';
import { Bot, ChevronLeft, Dices, Play, Users } from 'lucide-react';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from '../game/characters.ts';
import type { BotLevel, DiceMode } from '../game/rules.ts';
import { I18N, type Lang } from '../i18n.ts';
import { CharacterSelector } from './CharacterSelector.tsx';
import { HorsePiece } from './HorsePiece.tsx';

export interface SetupConfig {
  mode: 'bot' | 'local';
  players: 2 | 3 | 4;
  diceMode: DiceMode;
  botLevel: BotLevel;
  firstSeat: 'random' | SeatIndex;
  /** Ghế/màu của người chơi khi đấu bot; các ghế hoạt động còn lại là bot. */
  humanSeat: SeatIndex;
}

export const DEFAULT_SETUP: SetupConfig = {
  mode: 'bot',
  players: 2,
  diceMode: 'two',
  botLevel: 'casual',
  firstSeat: 'random',
  humanSeat: 0,
};

/** Ghế được dùng theo số người chơi (docs/10): 2 → 0,2; 3 → 0,1,2; 4 → cả bốn. */
export function seatsForPlayers(players: 2 | 3 | 4): SeatIndex[] {
  if (players === 2) return [0, 2];
  if (players === 3) return [0, 1, 2];
  return [0, 1, 2, 3];
}

interface SetupScreenProps {
  lang: Lang;
  config: SetupConfig;
  onChangeConfig: (next: SetupConfig) => void;
  seatCharacters: Record<SeatIndex, CharacterId>;
  onSelectCharacter: (seat: SeatIndex, character: CharacterId) => void;
  onStart: () => void;
  onBack: () => void;
}

export const SetupScreen: React.FC<SetupScreenProps> = ({
  lang,
  config,
  onChangeConfig,
  seatCharacters,
  onSelectCharacter,
  onStart,
  onBack,
}) => {
  const t = I18N[lang];
  const activeSeats = useMemo(() => seatsForPlayers(config.players), [config.players]);
  // Chỉ tính linh vật của các ghế đang chơi để không khóa oan lựa chọn của ghế trống.
  const takenCharacters = useMemo(
    () =>
      new Set<CharacterId>(
        activeSeats.map((seat) => seatCharacters[seat] ?? DEFAULT_SEAT_CHARACTERS[seat])
      ),
    [activeSeats, seatCharacters]
  );

  const patch = (partial: Partial<SetupConfig>) => {
    const next = { ...config, ...partial };
    const active = seatsForPlayers(next.players);
    if (next.firstSeat !== 'random' && !active.includes(next.firstSeat)) {
      next.firstSeat = 'random';
    }
    if (next.mode === 'bot' && !active.includes(next.humanSeat)) {
      next.humanSeat = active[0];
    }
    onChangeConfig(next);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex flex-col safe-frame">
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="pointer-events-auto inline-flex min-h-[44px] items-center gap-1 rounded-2xl border-2 border-[#321E14] bg-[#FAF0DC]/95 px-3 text-xs font-extrabold text-[#321E14] shadow-toy-sm transition-colors hover:bg-[#FAD282] cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
          {t.back}
        </button>
        <div className="pointer-events-auto rounded-2xl border-2 border-[#321E14] bg-[#FAF0DC]/95 px-3 py-2 text-xs font-black tracking-wide text-[#321E14] shadow-toy-sm">
          {config.mode === 'bot' ? t.setupBot : t.setupLocal}
        </div>
      </header>

      <div className="mt-2 flex min-h-0 flex-1 justify-center">
        <div className="pointer-events-auto flex max-h-full w-full max-w-lg flex-col overflow-y-auto custom-scrollbar rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC]/97 p-4 shadow-toy">
          <h2 className="font-display text-xl font-black text-[#321E14]">{t.setupTitle}</h2>

          {/* Số người chơi */}
          <section className="mt-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-[#5B4435]">
              {config.mode === 'bot' ? <Bot className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5" />}
              {t.playersLabel}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([2, 3, 4] as const).map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => patch({ players: count })}
                  className={`min-h-[44px] rounded-xl border-2 text-sm font-extrabold transition-colors cursor-pointer ${
                    config.players === count
                      ? 'border-[#321E14] bg-[#FAD282] text-[#321E14]'
                      : 'border-[#321E14]/20 bg-[#FFF9ED] text-[#5B4435] hover:border-[#321E14]/50'
                  }`}
                >
                  {count}
                </button>
              ))}
            </div>
          </section>

          {/* Xúc xắc */}
          <section className="mt-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-[#5B4435]">
              <Dices className="h-3.5 w-3.5" />
              {t.diceLabel}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['one', 'two'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => patch({ diceMode: mode })}
                  className={`rounded-xl border-2 px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    config.diceMode === mode
                      ? 'border-[#321E14] bg-[#FAD282]'
                      : 'border-[#321E14]/20 bg-[#FFF9ED] hover:border-[#321E14]/50'
                  }`}
                >
                  <span className="block text-xs font-extrabold text-[#321E14]">
                    {mode === 'one' ? t.oneDiceLong : t.diceTwo}
                  </span>
                  <span className="mt-0.5 block text-[10px] font-semibold leading-snug text-[#5B4435]">
                    {mode === 'one' ? t.diceOneDesc : t.diceTwoDesc}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* Độ khó bot */}
          {config.mode === 'bot' && (
            <section className="mt-3">
              <div className="mb-1.5 text-[11px] font-extrabold tracking-wide text-[#5B4435]">
                {t.botLevelLabel}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(['casual', 'smart'] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => patch({ botLevel: level })}
                    className={`min-h-[44px] rounded-xl border-2 text-sm font-extrabold transition-colors cursor-pointer ${
                      config.botLevel === level
                        ? 'border-[#321E14] bg-[#FAD282] text-[#321E14]'
                        : 'border-[#321E14]/20 bg-[#FFF9ED] text-[#5B4435] hover:border-[#321E14]/50'
                    }`}
                  >
                    {level === 'casual' ? t.botCasual : t.botSmart}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Màu/ghế của người chơi khi đấu bot */}
          {config.mode === 'bot' && (
            <section className="mt-3">
              <div className="mb-1.5 text-[11px] font-extrabold tracking-wide text-[#5B4435]">
                {t.yourSeatLabel}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeSeats.map((seat) => (
                  <button
                    key={seat}
                    type="button"
                    onClick={() => patch({ humanSeat: seat })}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-2 px-3 text-xs font-extrabold transition-colors cursor-pointer ${
                      config.humanSeat === seat
                        ? 'border-[#321E14] bg-[#FAD282] text-[#321E14]'
                        : 'border-[#321E14]/20 bg-[#FFF9ED] text-[#5B4435] hover:border-[#321E14]/50'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: SEAT_THEMES[seat].primary }}
                    />
                    {t.seatShortNames[seat]}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Người đi trước */}
          <section className="mt-3">
            <div className="mb-1.5 text-[11px] font-extrabold tracking-wide text-[#5B4435]">
              {t.firstSeatLabel}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => patch({ firstSeat: 'random' })}
                className={`min-h-[40px] rounded-xl border-2 px-3 text-xs font-extrabold transition-colors cursor-pointer ${
                  config.firstSeat === 'random'
                    ? 'border-[#321E14] bg-[#FAD282] text-[#321E14]'
                    : 'border-[#321E14]/20 bg-[#FFF9ED] text-[#5B4435] hover:border-[#321E14]/50'
                }`}
              >
                {t.firstSeatRandom}
              </button>
              {activeSeats.map((seat) => (
                <button
                  key={seat}
                  type="button"
                  onClick={() => patch({ firstSeat: seat })}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-2 px-2.5 text-xs font-extrabold transition-colors cursor-pointer ${
                    config.firstSeat === seat
                      ? 'border-[#321E14] bg-[#FAD282] text-[#321E14]'
                      : 'border-[#321E14]/20 bg-[#FFF9ED] text-[#5B4435] hover:border-[#321E14]/50'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: SEAT_THEMES[seat].primary }}
                  />
                  {t.seatShortNames[seat]}
                  {config.mode === 'bot' && seat !== config.humanSeat ? ` · ${t.botSeatTag}` : ''}
                </button>
              ))}
            </div>
          </section>

          {/* Bảng ghế + linh vật */}
          <section className="mt-3">
            <div className="mb-1.5 text-[11px] font-extrabold tracking-wide text-[#5B4435]">
              {t.characterSelectorTitle}
            </div>
            <div className="mb-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {([0, 1, 2, 3] as SeatIndex[]).map((seat) => {
                const active = activeSeats.includes(seat);
                const isBot = active && config.mode === 'bot' && seat !== config.humanSeat;
                return (
                  <div
                    key={seat}
                    className={`flex items-center gap-1.5 rounded-xl border-2 px-2 py-1.5 ${
                      active
                        ? 'border-[#321E14]/30 bg-[#FFF9ED]'
                        : 'border-dashed border-[#321E14]/15 bg-[#FFF9ED]/40 opacity-45'
                    }`}
                  >
                    <HorsePiece
                      seat={seat}
                      horseId={0}
                      character={seatCharacters[seat] ?? DEFAULT_SEAT_CHARACTERS[seat]}
                      size={26}
                      lang={lang}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-[10px] font-extrabold tracking-wide text-[#5B4435]">
                        {t.seatShortNames[seat]}
                      </div>
                      <div className="truncate text-[11px] font-bold text-[#321E14]">
                        {!active ? '—' : isBot ? t.botSeatTag : t.humanSeatTag}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <CharacterSelector
              lang={lang}
              seatCharacters={seatCharacters}
              onSelectCharacter={onSelectCharacter}
              canEditSeat={(seat) => activeSeats.includes(seat)}
              disabledCharacters={takenCharacters}
            />
          </section>

          <button
            type="button"
            onClick={onStart}
            className="mt-4 flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#321E14] bg-[#C43C34] px-4 font-display text-lg font-black text-[#FAF0DC] shadow-toy-sm transition-all hover:-translate-y-0.5 hover:bg-[#A93229] active:translate-y-0.5 cursor-pointer"
          >
            <Play className="h-5 w-5" />
            {t.startMatch}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SetupScreen;
