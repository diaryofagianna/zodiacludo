import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import {
  CLOCKWISE_SEATS,
  OUTER_TRACK_COORDS,
  SEAT_THEMES,
  getHorseBoardCoord,
  type SeatIndex,
} from '../game/boardGeometry.ts';
import {
  rebuildReplayFromCommandLog,
  type MatchRecord,
  type ReplayEvent,
} from '../game/playerProfile.ts';
import { I18N, type Lang } from '../i18n.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import { SeatShapeBadge } from './SeatShapeBadge.tsx';

interface ReplayModalProps {
  open: boolean;
  lang: Lang;
  match: MatchRecord | null;
  onClose: () => void;
}

const ZONE_MAP = {
  S: 'STABLE',
  T: 'TRACK',
  F: 'FINISH',
} as const;

export const ReplayModal: React.FC<ReplayModalProps> = ({
  open,
  lang,
  match,
  onClose,
}) => {
  const t = I18N[lang];
  const events: ReplayEvent[] = useMemo(() => {
    if (!match) return [];
    if (match.commandLog) {
      const rebuilt = rebuildReplayFromCommandLog(match.commandLog);
      if (rebuilt) return rebuilt.events;
    }
    return match.replay ?? [];
  }, [match]);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (open) {
      setStepIdx(0);
      setPlaying(events.length > 1);
    } else {
      setPlaying(false);
    }
  }, [open, match?.id, events.length]);

  useEffect(() => {
    if (!open || !playing || events.length <= 1) return;
    if (stepIdx >= events.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStepIdx((prev) => Math.min(events.length - 1, prev + 1));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [open, playing, stepIdx, events.length]);

  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open && Boolean(match), containerRef);

  if (!open || !match) return null;

  const current = events[stepIdx] ?? null;
  const winnerLabel =
    match.winnerName ?? (match.winnerSeat !== null ? t.seatNames[match.winnerSeat] : t.victoryDrawTitle);

  const formatEventCaption = (ev: ReplayEvent) => {
    const seatName = t.seatNames[ev.seat];
    switch (ev.kind) {
      case 'start':
        return `${seatName} · ${t.replayEventStart}`;
      case 'roll':
        return `${seatName} · ${t.replayEventRoll((ev.dice ?? []).join(' & '))}`;
      case 'kick':
        return `${seatName} · ${t.replayEventKick}`;
      case 'finish':
        return `${seatName} · ${t.replayEventFinish}`;
      case 'skip':
        return `${seatName} · ${t.replayEventSkip}`;
      case 'win':
        return `${seatName} · ${t.replayEventWin}`;
      default:
        return `${seatName} · ${t.replayEventMove}`;
    }
  };

  const cell = 20;
  const boardSize = 15 * cell;

  const pieces = current
    ? current.board.map(([z, progress], flatIdx) => {
        const seat = Math.floor(flatIdx / 4) as SeatIndex;
        const horseId = flatIdx % 4;
        const coord = getHorseBoardCoord(seat, horseId, ZONE_MAP[z] ?? 'STABLE', progress);
        return {
          key: `${seat}-${horseId}`,
          seat,
          horseId,
          cx: (coord.col + 0.5) * cell,
          cy: (coord.row + 0.5) * cell,
        };
      })
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="replay-modal-title"
      ref={containerRef}
      tabIndex={-1}
      className="absolute inset-0 z-50 flex items-center justify-center safe-frame bg-[#321E14]/60 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-full flex flex-col bg-[#FAF0DC] border-2 border-[#321E14] rounded-3xl shadow-2xl text-[#321E14] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#321E14]/20 shrink-0">
          <div className="min-w-0">
            <h2 id="replay-modal-title" className="font-display text-base sm:text-lg font-extrabold truncate">
              {t.replayModalTitle}
            </h2>
            <p className="text-[11px] font-semibold text-[#5B4435] truncate normal-case">
              {t.victoryWinner(winnerLabel)} · {t.victoryStatsTurns(match.turns)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.replayCloseAria}
            className="w-10 h-10 rounded-xl bg-[#E8EFCF] border border-[#321E14]/30 flex items-center justify-center hover:bg-[#FAD282] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-3.5">
          {events.length === 0 || !current ? (
            <div className="py-10 text-center text-sm font-semibold text-[#5B4435]">
              {t.replayEmpty}
            </div>
          ) : (
            <>
              <div className="mx-auto w-full max-w-[300px] aspect-square rounded-2xl bg-[#FFF9ED] border-2 border-[#321E14]/35 p-2 shadow-inner">
                <svg
                  viewBox={`0 0 ${boardSize} ${boardSize}`}
                  className="w-full h-full"
                  role="img"
                  aria-label={t.replayModalTitle}
                >
                  {CLOCKWISE_SEATS.map((seat) => {
                    const theme = SEAT_THEMES[seat];
                    return (
                      <g key={`yard-${seat}`}>
                        <rect
                          x={theme.yardOrigin.col * cell + 3}
                          y={theme.yardOrigin.row * cell + 3}
                          width={6 * cell - 6}
                          height={6 * cell - 6}
                          rx={12}
                          fill={theme.light}
                          stroke={theme.primary}
                          strokeWidth={2}
                        />
                        {theme.stablePads.map((pad, idx) => (
                          <circle
                            key={`pad-${seat}-${idx}`}
                            cx={(pad.col + 0.5) * cell}
                            cy={(pad.row + 0.5) * cell}
                            r={7.5}
                            fill="#FFF9ED"
                            stroke={theme.border}
                            strokeWidth={1.5}
                          />
                        ))}
                        {theme.finishCells.map((fc, idx) => (
                          <rect
                            key={`fin-${seat}-${idx}`}
                            x={fc.col * cell + 2}
                            y={fc.row * cell + 2}
                            width={cell - 4}
                            height={cell - 4}
                            rx={4}
                            fill={theme.light}
                            stroke={theme.primary}
                            strokeWidth={1.2}
                          />
                        ))}
                      </g>
                    );
                  })}

                  <circle
                    cx={7.5 * cell}
                    cy={7.5 * cell}
                    r={9}
                    fill="#FAD282"
                    stroke="#321E14"
                    strokeWidth={1.5}
                  />

                  {OUTER_TRACK_COORDS.map((coord, idx) => (
                    <circle
                      key={`tr-${idx}`}
                      cx={(coord.col + 0.5) * cell}
                      cy={(coord.row + 0.5) * cell}
                      r={6}
                      fill="#FAF0DC"
                      stroke="#321E14"
                      strokeOpacity={0.28}
                      strokeWidth={1.2}
                    />
                  ))}

                  {pieces.map((p) => {
                    const color = SEAT_THEMES[p.seat].primary;
                    return (
                      <g key={p.key} transform={`translate(${p.cx}, ${p.cy})`}>
                        {p.seat === 0 && (
                          <circle r={6.2} fill={color} stroke="#321E14" strokeWidth={1.4} />
                        )}
                        {p.seat === 1 && (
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
                        {p.seat === 2 && (
                          <polygon
                            points="0,-6.8 6.4,5.2 -6.4,5.2"
                            fill={color}
                            stroke="#321E14"
                            strokeWidth={1.4}
                            strokeLinejoin="round"
                          />
                        )}
                        {p.seat === 3 && (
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

              <div className="px-3.5 py-2.5 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/25 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <SeatShapeBadge seat={current.seat} size={14} />
                  <span className="text-xs sm:text-sm font-bold text-[#321E14] truncate">
                    {formatEventCaption(current)}
                  </span>
                </div>
                <span className="font-mono text-[11px] font-bold text-[#5B4435] whitespace-nowrap tabular-nums">
                  {t.replayStepLabel(stepIdx + 1, events.length)}
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(0, events.length - 1)}
                value={stepIdx}
                aria-label={t.replayModalTitle}
                onChange={(e) => {
                  setPlaying(false);
                  setStepIdx(Number(e.target.value));
                }}
                className="w-full accent-[#F15F57] cursor-pointer"
              />

              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setStepIdx((prev) => Math.max(0, prev - 1));
                  }}
                  disabled={stepIdx <= 0}
                  aria-label={t.replayPrev}
                  className="h-11 px-3.5 rounded-xl bg-[#E8EFCF] border border-[#321E14]/35 text-xs font-bold inline-flex items-center gap-1 hover:bg-[#FAD282] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">{t.replayPrev}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (stepIdx >= events.length - 1) {
                      setStepIdx(0);
                      setPlaying(true);
                    } else {
                      setPlaying((p) => !p);
                    }
                  }}
                  className="h-11 px-5 rounded-xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-[#A93229] cursor-pointer"
                >
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                  {playing ? t.replayPause : t.replayPlay}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setStepIdx((prev) => Math.min(events.length - 1, prev + 1));
                  }}
                  disabled={stepIdx >= events.length - 1}
                  aria-label={t.replayNext}
                  className="h-11 px-3.5 rounded-xl bg-[#E8EFCF] border border-[#321E14]/35 text-xs font-bold inline-flex items-center gap-1 hover:bg-[#FAD282] disabled:opacity-40 cursor-pointer"
                >
                  <span className="hidden sm:inline">{t.replayNext}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReplayModal;
