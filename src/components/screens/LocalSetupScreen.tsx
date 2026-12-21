import React, { useMemo } from 'react';
import { Play } from 'lucide-react';
import { CLOCKWISE_SEATS, SEAT_THEMES, type SeatIndex } from '../../game/boardGeometry.ts';
import type { CharacterId } from '../../game/characters.ts';
import type { BotDifficulty, DiceMode, PlayerConfig, SeatControl } from '../../game/rules.ts';
import { I18N, isDefaultPlayerName, type Lang } from '../../i18n.ts';
import { CharacterSelector } from '../CharacterSelector.tsx';
import { HorsePiece } from '../HorsePiece.tsx';
import { SeatShapeBadge } from '../SeatShapeBadge.tsx';

interface LocalSetupScreenProps {
  lang: Lang;
  seatCharacters: Record<SeatIndex, CharacterId>;
  onChangeSeatCharacter: (seat: SeatIndex, character: CharacterId) => void;
  localPlayers: Record<SeatIndex, PlayerConfig>;
  onUpdateLocalPlayer: (seat: SeatIndex, patch: Partial<PlayerConfig>) => void;
  localDiceMode: DiceMode;
  onChangeLocalDiceMode: (mode: DiceMode) => void;
  turnHandoffEnabled?: boolean;
  onChangeTurnHandoffEnabled?: (enabled: boolean) => void;
  onStartLocalCustom: () => void;
}

/**
 * Thiết lập ván chuyền tay 2–4 người trên cùng một thiết bị (PreGameScreen 'LOCAL_SETUP').
 * Khác SetupScreen ở chỗ mỗi ghế có tên riêng và có thể là người, bot hoặc tắt.
 */
export const LocalSetupScreen: React.FC<LocalSetupScreenProps> = ({
  lang,
  seatCharacters,
  onChangeSeatCharacter,
  localPlayers,
  onUpdateLocalPlayer,
  localDiceMode,
  onChangeLocalDiceMode,
  turnHandoffEnabled = false,
  onChangeTurnHandoffEnabled,
  onStartLocalCustom,
}) => {
  const t = I18N[lang];
  const activeLocalCount = CLOCKWISE_SEATS.filter(
    (s) => localPlayers[s].control !== 'off'
  ).length;

  // Chỉ khoá linh vật đang dùng ở các ghế bật; `classic` được miễn (adr-0039).
  const takenCharacters = useMemo(
    () =>
      new Set<CharacterId>(
        CLOCKWISE_SEATS.filter((seat) => localPlayers[seat].control !== 'off')
          .map((seat) => seatCharacters[seat])
          .filter((character) => character !== 'classic')
      ),
    [localPlayers, seatCharacters]
  );

  const applyPlayerCount = (count: 2 | 3 | 4) => {
    const activeSeats: SeatIndex[] =
      count === 2 ? [0, 2] : count === 3 ? [0, 1, 2] : [0, 1, 2, 3];
    for (const seat of CLOCKWISE_SEATS) {
      const shouldBeActive = activeSeats.includes(seat);
      const seatName = t.seatNames[seat];
      const current = localPlayers[seat];
      if (!shouldBeActive) {
        onUpdateLocalPlayer(seat, { control: 'off' });
      } else if (current.control === 'off') {
        const shouldResetName = isDefaultPlayerName(seat, current.name);
        onUpdateLocalPlayer(seat, {
          control: 'human',
          name: shouldResetName ? t.defaultPlayerHuman(seatName) : current.name,
        });
      }
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[#321E14]/15">
        <span className="text-xs font-bold text-[#321E14]">{t.playerCountLabel}</span>
        <div className="flex items-center gap-1 p-1 bg-[#E8EFCF] border border-[#321E14]/25 rounded-xl">
          {([2, 3, 4] as const).map((cnt) => (
            <button
              key={cnt}
              type="button"
              onClick={() => applyPlayerCount(cnt)}
              className={`min-w-[44px] min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                activeLocalCount === cnt ? 'bg-[#321E14] text-[#FAF0DC]' : 'text-[#321E14]'
              }`}
            >
              {cnt}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {CLOCKWISE_SEATS.map((seat) => {
          const theme = SEAT_THEMES[seat];
          const seatName = t.seatNames[seat];
          const player = localPlayers[seat];
          return (
            <div
              key={seat}
              className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-2.5 p-2.5 rounded-2xl border border-[#321E14]/25 bg-[#FFF9ED]"
            >
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-[#321E14]/15"
                  style={{ backgroundColor: theme.light }}
                >
                  <HorsePiece
                    seat={seat}
                    horseId={0}
                    character={seatCharacters[seat]}
                    size={32}
                    lang={lang}
                  />
                </div>
                <SeatShapeBadge seat={seat} size={13} />
                <input
                  type="text"
                  value={player.name}
                  disabled={player.control === 'off'}
                  maxLength={20}
                  aria-label={seatName}
                  onChange={(e) => onUpdateLocalPlayer(seat, { name: e.target.value })}
                  className="flex-1 min-w-0 bg-transparent text-base sm:text-sm font-bold text-[#321E14] focus:outline-none border-b border-transparent focus:border-[#321E14] py-1 disabled:opacity-45"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-end shrink-0">
                {player.control === 'bot' && (
                  <div className="flex items-center gap-0.5 p-0.5 bg-[#FAD282]/55 border border-[#321E14]/20 rounded-xl">
                    {(['casual', 'smart'] as BotDifficulty[]).map((diff) => (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => onUpdateLocalPlayer(seat, { botDifficulty: diff })}
                        className={`px-2 min-h-[34px] py-1 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                          (player.botDifficulty ?? 'smart') === diff
                            ? 'bg-[#321E14] text-[#FAF0DC]'
                            : 'text-[#321E14]'
                        }`}
                      >
                        {diff === 'casual' ? t.botCasual : t.botSmart}
                      </button>
                    ))}
                  </div>
                )}
                <div className="w-full sm:w-auto grid grid-cols-3 sm:flex items-center gap-1 bg-[#E8EFCF] border border-[#321E14]/20 p-0.5 rounded-xl shrink-0">
                  {(['human', 'bot', 'off'] as SeatControl[]).map((ctrl) => (
                    <button
                      key={ctrl}
                      type="button"
                      onClick={() => {
                        const shouldResetName = isDefaultPlayerName(seat, player.name);
                        onUpdateLocalPlayer(seat, {
                          control: ctrl,
                          name: shouldResetName
                            ? ctrl === 'bot'
                              ? t.defaultPlayerBot(seatName)
                              : ctrl === 'human'
                                ? t.defaultPlayerHuman(seatName)
                                : player.name
                            : player.name,
                        });
                      }}
                      className={`px-2.5 sm:px-3 min-h-[38px] py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap text-center ${
                        player.control === ctrl
                          ? 'bg-[#321E14] text-[#FAF0DC]'
                          : 'text-[#321E14]'
                      }`}
                    >
                      {ctrl === 'human' ? t.ctrlHuman : ctrl === 'bot' ? t.ctrlBot : t.ctrlOff}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#321E14]/15">
        <span className="text-xs font-bold text-[#321E14]">{t.diceModeLabel}</span>
        <div className="flex items-center gap-1 p-1 bg-[#E8EFCF] border border-[#321E14]/25 rounded-xl">
          {(['two', 'one'] as DiceMode[]).map((dm) => (
            <button
              key={dm}
              type="button"
              onClick={() => onChangeLocalDiceMode(dm)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                localDiceMode === dm ? 'bg-[#321E14] text-[#FAF0DC]' : 'text-[#321E14]'
              }`}
            >
              {dm === 'two' ? t.twoDiceShort : t.oneDice}
            </button>
          ))}
        </div>
      </div>

      {onChangeTurnHandoffEnabled && (
        <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/25 cursor-pointer">
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#321E14]">{t.turnHandoffToggleLabel}</div>
            <div className="text-[11px] text-[#5B4435] leading-snug">{t.turnHandoffToggleDesc}</div>
          </div>
          <input
            type="checkbox"
            checked={turnHandoffEnabled}
            onChange={(e) => onChangeTurnHandoffEnabled(e.target.checked)}
            className="w-5 h-5 accent-[#F15F57] shrink-0 cursor-pointer"
          />
        </label>
      )}

      <div className="pt-1 flex justify-center">
        <CharacterSelector
          lang={lang}
          seatCharacters={seatCharacters}
          onSelectCharacter={onChangeSeatCharacter}
          canEditSeat={(seat) => localPlayers[seat].control !== 'off'}
          disabledCharacters={takenCharacters}
        />
      </div>

      {activeLocalCount < 2 && (
        <p className="text-xs font-semibold text-[#F15F57]">{t.needTwoTeams}</p>
      )}

      <button
        type="button"
        data-start="true"
        disabled={activeLocalCount < 2}
        onClick={onStartLocalCustom}
        className="w-full h-13 sm:h-14 px-6 rounded-2xl bg-[#F15F57] border border-[#321E14] text-[#FAF0DC] font-display font-extrabold text-base flex items-center justify-center gap-2 hover:bg-[#DF4E46] disabled:opacity-45 cursor-pointer whitespace-nowrap"
      >
        <Play className="w-5 h-5 fill-current" />
        {t.enter3dBoard}
      </button>
    </div>
  );
};

export default LocalSetupScreen;
