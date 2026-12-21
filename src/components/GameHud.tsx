import React from 'react';
import {
  Home,
  Lock,
  RefreshCw,
  RotateCcw,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import {
  activeSeats,
  completedPieces,
  progressPoints,
  type GameState,
  type MoveOption,
} from '../game/rules.ts';
import { I18N, type Lang } from '../i18n.ts';
import { DieFace } from './DiceTray.tsx';
import { HorsePiece } from './HorsePiece.tsx';

interface GameHudProps {
  lang: Lang;
  game: GameState;
  moves: MoveOption[];
  selectedHorse: { seat: SeatIndex; horseId: number } | null;
  selectedDieFilter: number | null;
  /** Chỉ số chip đang được chọn bằng phím 1–4 (docs/20 · a11y), null khi không dùng bàn phím. */
  keyboardMoveIndex?: number | null;
  soundOn: boolean;
  cameraLocked: boolean;
  onToggleSound: () => void;
  onRoll: () => void;
  onSelectHorse: (seat: SeatIndex, horseId: number) => void;
  onSelectDieFilter: (index: number | null) => void;
  onExecuteMove: (move: MoveOption) => void;
  onResetCamera: () => void;
  onZoom: (dir: 'in' | 'out') => void;
  onToggleLock: () => void;
  onRestart: () => void;
  onHome: () => void;
}

function moveLabel(t: (typeof I18N)[Lang], move: MoveOption): string {
  let base: string;
  switch (move.kind) {
    case 'deploy':
      base = t.moveDeploy;
      break;
    case 'track':
      base = t.moveTrack(move.diceValues.reduce((sum, v) => sum + v, 0));
      break;
    case 'home-enter':
      base = t.moveHomeEnter;
      break;
    default:
      base = t.moveHomeMove;
      break;
  }
  const extras: string[] = [];
  if (move.kicks.length > 0) extras.push(t.moveCapture);
  if (move.finishes) extras.push(t.moveFinish);
  return extras.length > 0 ? `${base} · ${extras.join(' · ')}` : base;
}

export const GameHud: React.FC<GameHudProps> = ({
  lang,
  game,
  moves,
  selectedHorse,
  selectedDieFilter,
  keyboardMoveIndex = null,
  soundOn,
  cameraLocked,
  onToggleSound,
  onRoll,
  onSelectHorse,
  onSelectDieFilter,
  onExecuteMove,
  onResetCamera,
  onZoom,
  onToggleLock,
  onRestart,
  onHome,
}) => {
  const t = I18N[lang];
  const seats = activeSeats(game);
  const current = game.players[game.currentSeat];
  const isHumanTurn = current.control === 'human';
  const isRollPhase = game.phase === 'ROLL';
  const isMovePhase = game.phase === 'MOVE';
  const dice = game.roll?.dice ?? game.lastDice;
  const used = game.roll?.used ?? [];
  const canPickDie =
    isHumanTurn && isMovePhase && game.roll !== null && game.roll.dice.length === 2 && game.roll.mode === null;

  const visibleMoves = moves.filter((move) => {
    if (selectedHorse && (move.seat !== selectedHorse.seat || move.horseId !== selectedHorse.horseId)) {
      return false;
    }
    if (selectedDieFilter !== null) {
      if (move.dieIndices.length !== 1 || move.dieIndices[0] !== selectedDieFilter) return false;
    }
    return true;
  });

  const hint = !isHumanTurn
    ? t.botThinking
    : isRollPhase
      ? t.rollButton
      : selectedHorse
        ? t.chooseTargetHint
        : t.chooseHorseHint;

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex flex-col justify-between safe-frame">
      {/* Top bar */}
      <header className="flex items-start justify-between gap-2">
        <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-2 rounded-2xl border-2 border-[#321E14] bg-[#FAF0DC]/95 px-2.5 py-1.5 shadow-toy-sm">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border-2"
            style={{
              backgroundColor: SEAT_THEMES[game.currentSeat].light,
              borderColor: SEAT_THEMES[game.currentSeat].primary,
            }}
          >
            <HorsePiece
              seat={game.currentSeat}
              horseId={0}
              character={current.character}
              size={24}
              lang={lang}
            />
          </span>
          <div className="min-w-0">
            <div className="font-display text-[13px] font-extrabold leading-tight text-[#321E14]">
              {t.turnBanner(t.seatNames[game.currentSeat], t.characterNames[current.character])}
            </div>
            <div className="truncate text-[11px] font-bold text-[#5B4435]" role="status" aria-live="polite">
              {hint}
            </div>
          </div>
        </div>

        <div className="pointer-events-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundOn ? t.soundOn : t.soundOff}
            className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#321E14] bg-[#FAF0DC]/95 text-[#321E14] shadow-toy-sm transition-colors hover:bg-[#FAD282] cursor-pointer"
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onResetCamera}
            aria-label={t.cameraReset}
            className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#321E14] bg-[#FAF0DC]/95 text-[#321E14] shadow-toy-sm transition-colors hover:bg-[#FAD282] cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleLock}
            aria-label={t.cameraLock}
            aria-pressed={cameraLocked}
            className={`flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#321E14] shadow-toy-sm transition-colors cursor-pointer ${
              cameraLocked ? 'bg-[#FAD282] text-[#321E14]' : 'bg-[#FAF0DC]/95 text-[#321E14] hover:bg-[#FAD282]'
            }`}
          >
            {cameraLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onHome}
            aria-label={t.homeButton}
            className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#321E14] bg-[#FAF0DC]/95 text-[#321E14] shadow-toy-sm transition-colors hover:bg-[#FAD282] cursor-pointer"
          >
            <Home className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Right-edge camera / restart cluster */}
      <div className="pointer-events-auto absolute right-2 top-1/2 flex -translate-y-1/2 flex-col gap-1.5">
        <button
          type="button"
          onClick={() => onZoom('in')}
          aria-label={t.zoomIn}
          className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#321E14] bg-[#FAF0DC]/90 text-[#321E14] shadow-toy-sm transition-colors hover:bg-[#FAD282] cursor-pointer"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onZoom('out')}
          aria-label={t.zoomOut}
          className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#321E14] bg-[#FAF0DC]/90 text-[#321E14] shadow-toy-sm transition-colors hover:bg-[#FAD282] cursor-pointer"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onRestart}
          aria-label={t.restartButton}
          className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#321E14] bg-[#FAF0DC]/90 text-[#321E14] shadow-toy-sm transition-colors hover:bg-[#FAD282] cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {/* Bottom area */}
      <div className="mx-auto flex w-full max-w-xl flex-col items-stretch gap-2">
        {/* Progress chips */}
        <div className="pointer-events-auto flex flex-wrap justify-center gap-1.5">
          {seats.map((seat) => {
            const player = game.players[seat];
            const done = completedPieces(game, seat);
            const isCurrent = seat === game.currentSeat;
            return (
              <div
                key={seat}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border-2 px-2 py-1 shadow-toy-sm ${
                  isCurrent ? 'border-[#321E14] bg-[#FAD282]' : 'border-[#321E14]/30 bg-[#FAF0DC]/90'
                }`}
              >
                <HorsePiece seat={seat} horseId={0} character={player.character} size={22} lang={lang} />
                <span className="text-[10px] font-extrabold text-[#321E14]">
                  {t.homePieces(done)}
                </span>
                <span className="text-[10px] font-bold text-[#5B4435]">
                  · {progressPoints(game, seat)}
                </span>
                {player.control === 'bot' && (
                  <span className="rounded bg-[#321E14]/80 px-1 text-[8px] font-black uppercase text-[#FAF0DC]">
                    {t.botSeatTag}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Dice + primary action */}
        <div className="pointer-events-auto flex items-center justify-center gap-2 rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC]/95 px-3 py-2.5 shadow-toy">
          <div className="flex items-center gap-2">
            {dice.map((value, index) => {
              const isUsed = used[index] === true;
              const clickable = canPickDie && !isUsed;
              const active =
                selectedDieFilter === null ? false : selectedDieFilter === index;
              return (
                <DieFace
                  key={index}
                  value={value}
                  used={isUsed}
                  active={active || (!canPickDie && !isUsed && isHumanTurn && isMovePhase && dice.length === 1)}
                  compact
                  onClick={clickable ? () => onSelectDieFilter(active ? null : index) : undefined}
                  label={isUsed ? t.dieUsedAria(value) : t.dieAria(value)}
                />
              );
            })}
          </div>

          {isHumanTurn && isRollPhase && (
            <button
              type="button"
              onClick={onRoll}
              aria-keyshortcuts="R"
              className="min-h-[48px] flex-1 rounded-2xl border-2 border-[#321E14] bg-[#F15F57] px-4 font-display text-base font-black text-[#FAF0DC] shadow-toy-sm transition-all hover:-translate-y-0.5 hover:bg-[#E04E46] active:translate-y-0.5 cursor-pointer"
            >
              {game.rollsThisTurn > 0 || game.bonusRollsUsed > 0 ? t.rollAgainButton : t.rollButton}
            </button>
          )}

          {!isHumanTurn && (
            <div className="flex-1 rounded-2xl border-2 border-dashed border-[#321E14]/30 px-3 py-2 text-center text-xs font-extrabold text-[#5B4435]">
              <span className="animate-pulse">{t.botThinking}</span>
            </div>
          )}

          {isHumanTurn && isMovePhase && (
            <div className="hidden flex-1 text-center text-[11px] font-bold text-[#5B4435] sm:block">
              {selectedHorse ? t.chooseTargetHint : t.chooseHorseHint}
            </div>
          )}
        </div>

        {/* Legal move chips */}
        {isHumanTurn && isMovePhase && visibleMoves.length > 0 && (
          <div className="pointer-events-auto max-h-[26dvh] overflow-y-auto custom-scrollbar rounded-2xl border-2 border-[#321E14]/25 bg-[#FAF0DC]/92 p-2 shadow-toy-sm">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wide text-[#5B4435]">
                {t.movesTitle}
              </span>
              {selectedHorse && (
                <button
                  type="button"
                  onClick={() => onSelectHorse(selectedHorse.seat, selectedHorse.horseId)}
                  className="text-[10px] font-bold text-[#5B4435] underline cursor-pointer"
                >
                  {t.cancel}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {visibleMoves.map((move, idx) => (
                <button
                  key={`${move.horseId}-${move.kind}-${move.toZone}-${move.toProgress}-${move.dieIndices.join(',')}-${idx}`}
                  type="button"
                  onClick={() => onExecuteMove(move)}
                  data-keyboard-active={keyboardMoveIndex === idx ? 'true' : undefined}
                  className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 px-2.5 py-1 text-xs font-extrabold transition-colors cursor-pointer ${
                    keyboardMoveIndex === idx ? 'ring-2 ring-[#F2B441] ring-offset-2 ring-offset-[#FAF0DC] ' : ''
                  }${
                    move.kicks.length > 0
                      ? 'border-[#321E14] bg-[#F15F57] text-[#FAF0DC] hover:bg-[#E04E46]'
                      : move.finishes
                        ? 'border-[#321E14] bg-[#49BBA4] text-[#FAF0DC] hover:bg-[#3AA791]'
                        : 'border-[#321E14]/30 bg-[#FFF9ED] text-[#321E14] hover:border-[#321E14] hover:bg-[#FAD282]'
                  }`}
                >
                  <HorsePiece
                    seat={move.seat}
                    horseId={move.horseId}
                    character={game.players[move.seat].character}
                    size={20}
                    lang={lang}
                  />
                  {moveLabel(t, move)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Gợi ý phím tắt — chỉ hiện trên màn hình có bàn phím */}
        <p className="hidden select-none text-center text-[10px] font-bold text-[#FAF0DC]/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)] md:block">
          {t.shortcutHint}
        </p>
      </div>
    </div>
  );
};

export default GameHud;
