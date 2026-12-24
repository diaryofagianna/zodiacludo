import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import { CHARACTER_IDS, type CharacterId } from '../game/characters.ts';
import { I18N, type Lang } from '../i18n.ts';
import { loadSeatCharacterGallery3D } from '../scene/avatarSnapshotClient.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import { HorsePiece } from './HorsePiece.tsx';

// Display order matching the 4 seat tabs: Blue (3), Yellow (2), Red (0), Green (1)
const DISPLAY_SEATS: SeatIndex[] = [3, 2, 0, 1];

interface CharacterSelectorProps {
  lang: Lang;
  seatCharacters: Record<SeatIndex, CharacterId>;
  onSelectCharacter: (seat: SeatIndex, character: CharacterId) => void;
  canEditSeat?: (seat: SeatIndex) => boolean;
  disabledCharacters?: ReadonlySet<CharacterId>;
}

export const CharacterSelector: React.FC<CharacterSelectorProps> = ({
  lang,
  seatCharacters,
  onSelectCharacter,
  canEditSeat,
  disabledCharacters,
}) => {
  const [activeTab, setActiveTab] = useState<SeatIndex | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(activeTab !== null, pickerRef);
  const [galleries, setGalleries] = useState<
    Partial<Record<SeatIndex, Record<CharacterId, string>>>
  >({});
  const t = I18N[lang];

  const gallery = activeTab !== null ? galleries[activeTab] ?? null : null;

  useEffect(() => {
    if (activeTab === null || galleries[activeTab]) return;
    let cancelled = false;
    const targetSeat = activeTab;
    void loadSeatCharacterGallery3D(targetSeat)
      .then((loaded) => {
        if (!cancelled && loaded) {
          setGalleries((prev) => ({ ...prev, [targetSeat]: loaded }));
        }
      })
      .catch(() => {
        // Fallback 2D HorsePiece remains rendered when gallery snapshots fail
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, galleries]);

  const handleTabClick = (seat: SeatIndex) => {
    if (canEditSeat && !canEditSeat(seat)) return;
    setActiveTab((prev) => (prev === seat ? null : seat));
  };

  return (
    <div className="pointer-events-auto relative w-full max-w-lg sm:max-w-2xl">
      {/* Opened 12-Zodiac + Classic Horse Picker Panel */}
      {activeTab !== null && (
        <div
          ref={pickerRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={t.characterPickerTitle(t.seatShortNames[activeTab])}
          className="mb-2 bg-[#FAF0DC]/98 border-2 border-[#321E14] rounded-3xl p-2.5 sm:p-4 [@media(max-height:500px)]:p-2.5 shadow-2xl text-[#321E14]"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#321E14]/15">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-3 h-3 rounded-full shrink-0 border border-[#321E14]/40"
                style={{ backgroundColor: SEAT_THEMES[activeTab].primary }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="font-display text-sm sm:text-base font-extrabold text-[#321E14] truncate">
                  {t.characterPickerTitle(t.seatNames[activeTab])}
                </div>
                <div className="text-[11px] font-medium text-[#5B4435] truncate">
                  {t.characterPickerHint}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab(null)}
              aria-label={t.characterCloseAria}
              className="w-11 h-11 rounded-xl bg-[#E8EFCF] border border-[#321E14]/30 text-[#321E14] flex items-center justify-center hover:bg-[#FAD282] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-2 min-[340px]:grid-cols-3 sm:grid-cols-4 gap-1.5 sm:gap-2 max-h-[min(36dvh,16rem)] [@media(max-height:500px)]:max-h-[26dvh] overflow-y-auto custom-scrollbar pr-1.5">
            {CHARACTER_IDS.map((charId) => {
              const isSelected = seatCharacters[activeTab] === charId;
              const isTaken = !isSelected && Boolean(disabledCharacters?.has(charId));
              const imgUrl = gallery?.[charId];
              return (
                <button
                  key={charId}
                  type="button"
                  disabled={isTaken}
                  onClick={() => {
                    if (isTaken) return;
                    onSelectCharacter(activeTab, charId);
                    setActiveTab(null);
                  }}
                  className={`relative flex flex-col items-center gap-1 p-2 min-h-[80px] sm:min-h-[84px] rounded-2xl border-2 transition-colors text-center ${
                    isSelected
                      ? 'bg-[#FAD282] border-[#321E14] cursor-pointer'
                      : isTaken
                        ? 'bg-[#FFF9ED]/50 border-[#321E14]/15 opacity-45 cursor-not-allowed'
                        : 'bg-[#FFF9ED] border-[#321E14]/20 hover:border-[#321E14]/60 hover:bg-[#FFF3D6] cursor-pointer'
                  }`}
                >
                  {isSelected && (
                    <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#321E14] text-[#FAF0DC] flex items-center justify-center">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                  {isTaken && (
                    <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-[#321E14]/80 text-[#FAF0DC] text-[9px] font-bold">
                      {t.zodiacTakenLabel}
                    </span>
                  )}
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center border border-[#321E14]/15"
                    style={{ backgroundColor: SEAT_THEMES[activeTab].light }}
                  >
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={t.characterNames[charId]}
                        draggable={false}
                        className="w-8 h-8 object-contain"
                      />
                    ) : (
                      <HorsePiece
                        seat={activeTab}
                        horseId={0}
                        character={charId}
                        size={32}
                        lang={lang}
                      />
                    )}
                  </div>
                  <div className="w-full text-[11px] font-extrabold text-[#321E14] truncate">
                    {t.characterNames[charId]}
                  </div>
                  <div className="w-full text-[10px] font-semibold text-[#5B4435] truncate">
                    {t.characterTaglines[charId]}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4 Seat Character Tabs: Blue · Yellow · Red · Green */}
      <div
        role="group"
        aria-label={t.characterSelectorTitle}
        className="grid grid-cols-2 sm:grid-cols-4 [@media(max-height:500px)]:grid-cols-4 gap-1.5 sm:gap-2 bg-[#FAF0DC]/95 border-2 border-[#321E14] rounded-2xl p-1.5 shadow-xl"
      >
        {DISPLAY_SEATS.map((seat) => {
          const theme = SEAT_THEMES[seat];
          const charId = seatCharacters[seat];
          const isOpen = activeTab === seat;
          const editable = !canEditSeat || canEditSeat(seat);

          return (
            <button
              key={seat}
              type="button"
              onClick={() => handleTabClick(seat)}
              disabled={!editable}
              aria-expanded={isOpen}
              className={`flex items-center gap-1 sm:gap-2 px-1.5 sm:px-2 min-h-[44px] py-1 rounded-xl border transition-colors min-w-0 text-left ${
                isOpen
                  ? 'bg-[#FAD282] border-[#321E14]'
                  : editable
                    ? 'bg-[#FFF9ED] border-[#321E14]/25 hover:bg-[#FFF2D4] cursor-pointer'
                    : 'bg-[#FFF9ED]/70 border-[#321E14]/15 opacity-60 cursor-default'
              }`}
            >
              <div
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center shrink-0 border border-[#321E14]/20"
                style={{ backgroundColor: theme.light }}
              >
                <HorsePiece
                  seat={seat}
                  horseId={0}
                  character={charId}
                  size={24}
                  lang={lang}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: theme.primary }}
                    aria-hidden="true"
                  />
                  <span className="text-[10px] font-extrabold tracking-wide text-[#5B4435] truncate">
                    {t.seatShortNames[seat]}
                  </span>
                </div>
                <div className="text-[11px] font-bold text-[#321E14] truncate">
                  {t.characterNames[charId]}
                </div>
              </div>
              {editable && (
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#5B4435] shrink-0 hidden sm:block transition-transform ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
