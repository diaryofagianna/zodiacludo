import React from 'react';
import { Dices, RotateCcw } from 'lucide-react';
import {
  CLOCKWISE_SEATS,
  OUTER_TRACK_COORDS,
  SEAT_THEMES,
  getHorseBoardCoord,
} from '../game/boardGeometry.ts';
import { activeSeats, type GameState, type MoveOption } from '../game/rules.ts';
import { I18N, type Lang } from '../i18n.ts';
import { SeatShapeBadge } from './SeatShapeBadge.tsx';

const CELL = 20;
const BOARD_SIZE = 15 * CELL;

export type SceneFallbackReason = 'no-webgl' | 'context-lost';

interface BoardFallbackProps {
  lang: Lang;
  gameState: GameState;
  /** Legal moves for the acting seat, exactly what the 3D board would light up. */
  legalMoves: readonly MoveOption[];
  canHumanAct: boolean;
  reason: SceneFallbackReason;
  onRoll: () => void;
  onExecuteMove: (move: MoveOption) => void;
  onRetry3D: () => void;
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

/**
 * Playable 2D surface shown in place of the 3D board when WebGL is missing or the drawing
 * buffer is lost. Piece and destination picking otherwise live only in the raycast scene, so
 * without this panel a player is locked out of a match they can still control (docs/20).
 */
export const BoardFallback: React.FC<BoardFallbackProps> = ({
  lang,
  gameState,
  legalMoves,
  canHumanAct,
  reason,
  onRoll,
  onExecuteMove,
  onRetry3D,
}) => {
  const t = I18N[lang];
  const currentSeat = gameState.currentSeat;
  const seats = activeSeats(gameState);
  // Same collapse the 3D board does — distinct dice that reach one cell are one pad — but
  // keyed per horse, because this surface has no "select the horse first" step.
  const padGroups = new Map<string, MoveOption[]>();
  for (const move of legalMoves) {
    const key = `${move.seat}:${move.horseId}:${move.toZone}:${move.toProgress}`;
    const existing = padGroups.get(key);
    if (existing) existing.push(move);
    else padGroups.set(key, [move]);
  }
  const pads = [...padGroups.values()];
  const actingSeat = gameState.players[currentSeat];

  const tokens = seats.flatMap((seat) =>
    gameState.horses[seat].map((horse) => {
      const coord = getHorseBoardCoord(seat, horse.id, horse.zone, horse.progress);
      return {
        key: `${seat}-${horse.id}`,
        seat,
        cx: (coord.col + 0.5) * CELL,
        cy: (coord.row + 0.5) * CELL,
      };
    })
  );
  const padCentres = pads.map((pad) => {
    const move = pad[0];
    const coord = getHorseBoardCoord(move.seat, move.horseId, move.toZone, move.toProgress);
    return {
      key: `${move.seat}:${move.horseId}:${move.toZone}:${move.toProgress}`,
      cx: (coord.col + 0.5) * CELL,
      cy: (coord.row + 0.5) * CELL,
    };
  });

  const showMoves = canHumanAct && gameState.phase === 'MOVE';
  const showRoll = canHumanAct && gameState.phase === 'ROLL';

  return (
    <div
      data-testid="board-fallback"
      className="flex h-full w-full flex-col items-center justify-center gap-2.5 overflow-y-auto custom-scrollbar bg-[#321E14] px-3 py-2 text-[#FAF0DC]"
    >
      <div className="flex w-full max-w-md items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10px] font-extrabold tracking-widest text-[#FAD282]">
            {t.boardFallbackTitle}
          </div>
          <p className="mt-0.5 text-[11px] font-semibold leading-snug text-[#FAF0DC]/80">
            {reason === 'context-lost' ? t.boardFallbackContextLost : t.webglErrorDesc}
          </p>
        </div>
        <button
          type="button"
          data-testid="board-fallback-retry"
          onClick={onRetry3D}
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-[#FAF0DC]/40 bg-[#FAF0DC]/10 px-3 text-[11px] font-bold text-[#FAF0DC] hover:bg-[#FAD282]/25 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {t.boardFallbackRetry}
        </button>
      </div>

      <div className="w-full max-w-[260px] aspect-square rounded-2xl bg-[#FFF9ED] border-2 border-[#321E14]/45 p-1.5">
        <svg
          viewBox={`0 0 ${BOARD_SIZE} ${BOARD_SIZE}`}
          className="w-full h-full"
          role="img"
          aria-label={t.boardFallbackTitle}
        >
          {CLOCKWISE_SEATS.filter((seat) => seats.includes(seat)).map((seat) => {
            const theme = SEAT_THEMES[seat];
            return (
              <g key={`yard-${seat}`}>
                <rect
                  x={theme.yardOrigin.col * CELL + 3}
                  y={theme.yardOrigin.row * CELL + 3}
                  width={6 * CELL - 6}
                  height={6 * CELL - 6}
                  rx={12}
                  fill={theme.light}
                  stroke={theme.primary}
                  strokeWidth={2}
                />
                {theme.finishCells.map((fc, idx) => (
                  <rect
                    key={`fin-${seat}-${idx}`}
                    x={fc.col * CELL + 2}
                    y={fc.row * CELL + 2}
                    width={CELL - 4}
                    height={CELL - 4}
                    rx={4}
                    fill={theme.light}
                    stroke={theme.primary}
                    strokeWidth={1.2}
                  />
                ))}
              </g>
            );
          })}

          {OUTER_TRACK_COORDS.map((coord, idx) => (
            <circle
              key={`tr-${idx}`}
              cx={(coord.col + 0.5) * CELL}
              cy={(coord.row + 0.5) * CELL}
              r={6}
              fill="#FAF0DC"
              stroke="#321E14"
              strokeOpacity={0.28}
              strokeWidth={1.2}
            />
          ))}

          {padCentres.map((pad) => (
            <circle
              key={`pad-${pad.key}`}
              data-testid="board-fallback-pad"
              cx={pad.cx}
              cy={pad.cy}
              r={9}
              fill="none"
              stroke="#F3C75F"
              strokeWidth={2.4}
            />
          ))}

          {tokens.map((token) => {
            const color = SEAT_THEMES[token.seat].primary;
            return (
              <g key={token.key} transform={`translate(${token.cx}, ${token.cy})`}>
                {token.seat === 0 && (
                  <circle r={6.2} fill={color} stroke="#321E14" strokeWidth={1.4} />
                )}
                {token.seat === 1 && (
                  <rect
                    x={-5.5}
                    y={-5.5}
                    width={11}
                    height={11}
                    rx={2}
                    fill={color}
                    stroke="#321E14"
                    strokeWidth={1.4}
                  />
                )}
                {token.seat === 2 && (
                  <polygon
                    points="0,-6.8 6.4,5.2 -6.4,5.2"
                    fill={color}
                    stroke="#321E14"
                    strokeWidth={1.4}
                    strokeLinejoin="round"
                  />
                )}
                {token.seat === 3 && (
                  <polygon
                    points="0,-6.8 6.8,0 0,6.8 -6.8,0"
                    fill={color}
                    stroke="#321E14"
                    strokeWidth={1.4}
                    strokeLinejoin="round"
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="w-full max-w-md">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-bold text-[#FAF0DC]/85">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <SeatShapeBadge seat={currentSeat} size={11} />
            <span className="truncate">
              {t.turnBanner(
                actingSeat.name || t.seatNames[currentSeat],
                t.characterNames[actingSeat.character]
              )}
            </span>
          </span>
          {gameState.lastDice.length > 0 && (
            <span className="font-mono tabular-nums shrink-0">
              {gameState.lastDice.join(' · ')}
            </span>
          )}
        </div>

        {showMoves ? (
          pads.length > 0 ? (
            <ul
              className="grid grid-cols-2 gap-2"
              aria-label={t.movesTitle}
              data-testid="board-fallback-moves"
            >
              {pads.map((pad) => {
                const move = pad[0];
                return (
                  <li key={`${move.seat}:${move.horseId}:${move.toZone}:${move.toProgress}`}>
                    <button
                      type="button"
                      data-testid="board-fallback-move"
                      data-seat={move.seat}
                      data-horse={move.horseId}
                      onClick={() => onExecuteMove(move)}
                      className="flex h-12 w-full flex-col items-start justify-center gap-0.5 rounded-xl border border-[#FAF0DC]/35 bg-[#FAF0DC]/10 px-2.5 text-left hover:bg-[#FAD282]/25 active:bg-[#FAD282]/35 cursor-pointer"
                    >
                      <span className="text-[10px] font-bold tracking-wide text-[#FAD282]">
                        {t.seatNames[move.seat]} · {move.horseId + 1}
                      </span>
                      <span className="truncate text-[11px] font-extrabold leading-tight">
                        {moveLabel(t, move)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-[11px] font-semibold text-[#FAF0DC]/70">{t.promptNoMoves}</p>
          )
        ) : showRoll ? (
          <button
            type="button"
            data-testid="board-fallback-roll"
            onClick={onRoll}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#321E14] bg-[#C43C34] text-sm font-extrabold text-[#FAF0DC] hover:bg-[#A93229] cursor-pointer"
          >
            <Dices className="w-4 h-4" />
            {t.rollButton}
          </button>
        ) : (
          <p className="text-[11px] font-semibold text-[#FAF0DC]/70">
            {actingSeat.control === 'bot' ? t.botThinking : t.boardFallbackWaiting}
          </p>
        )}
      </div>
    </div>
  );
};

export default BoardFallback;
