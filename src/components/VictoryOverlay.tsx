import React from 'react';
import { Home, RefreshCw, Trophy } from 'lucide-react';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import {
  getStandings,
  type GameState,
  type PlayerState,
} from '../game/rules.ts';
import { I18N, type Lang } from '../i18n.ts';
import { HorsePiece } from './HorsePiece.tsx';

interface VictoryOverlayProps {
  lang: Lang;
  game: GameState;
  onPlayAgain: () => void;
  onHome: () => void;
}

export function playerLabel(t: (typeof I18N)[Lang], player: PlayerState): string {
  const tag = player.control === 'bot' ? t.botSeatTag : t.humanSeatTag;
  return `${tag} ${player.seat + 1}`;
}

export const VictoryOverlay: React.FC<VictoryOverlayProps> = ({ lang, game, onPlayAgain, onHome }) => {
  const t = I18N[lang];
  const winner = game.winner;
  const isDraw = game.endReason === 'turn_cap' && winner === null;

  const standings = getStandings(game).map((row) => ({
    ...row,
    player: game.players[row.seat],
  }));
  const rankedRows = standings.filter((row) => !row.isExcluded);
  const excludedRows = standings.filter((row) => row.isExcluded);

  const winnerPlayer = winner !== null ? game.players[winner] : null;
  const botWon = winnerPlayer?.control === 'bot';
  const title = isDraw
    ? t.drawTitle
    : winnerPlayer
      ? winnerPlayer.control === 'bot'
        ? t.victoryBotTitle
        : t.victoryTitle(playerLabel(t, winnerPlayer))
      : t.drawTitle;

  return (
    <div className="pointer-events-none absolute inset-0 z-40 flex flex-col justify-end safe-frame">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {title}
      </div>
      <div className="mx-auto w-full max-w-md animate-rise-in">
        <div className="pointer-events-auto rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC]/96 p-4 shadow-toy sm:p-5">
          <div className="flex items-center gap-3">
            <span
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-2 border-[#321E14]"
              style={{
                backgroundColor: winner !== null ? SEAT_THEMES[winner].light : '#FAD282',
              }}
            >
              {winnerPlayer ? (
                <HorsePiece
                  seat={winner as SeatIndex}
                  horseId={0}
                  character={winnerPlayer.character}
                  size={36}
                  lang={lang}
                />
              ) : (
                <Trophy className="h-6 w-6 text-[#321E14]" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-[#5B4435]">
                <Trophy className="h-3.5 w-3.5 text-[#E6A700]" />
                {t.rankingTitle}
              </div>
              <h2 className="truncate font-display text-xl font-black leading-tight text-[#321E14]">
                {title}
              </h2>
              {botWon && (
                <p className="mt-0.5 text-[11px] font-semibold text-[#5B4435]">
                  {t.victoryBotExcludedNote}
                </p>
              )}
            </div>
          </div>

          {rankedRows.length > 0 && (
            <ul className="mt-3 space-y-1.5" aria-label={t.playerStandingsTitle}>
              {rankedRows.map((row) => (
                <li
                  key={row.seat}
                  data-seat={row.seat}
                  data-rank={row.rank ?? undefined}
                  data-tied={row.isTied ? 'true' : undefined}
                  className={`flex items-center gap-2 rounded-2xl border-2 px-2.5 py-2 ${
                    row.seat === winner
                      ? 'border-[#321E14] bg-[#FAD282]'
                      : 'border-[#321E14]/20 bg-[#FFF9ED]'
                  }`}
                >
                  <span className="shrink-0 text-center font-display text-xs font-black text-[#5B4435] min-w-[2.25rem]">
                    {row.isTied && row.rank !== null
                      ? t.rankTiedLabel(row.rank)
                      : row.rank}
                  </span>
                  <HorsePiece
                    seat={row.seat}
                    horseId={0}
                    character={row.player.character}
                    size={26}
                    lang={lang}
                  />
                  <span className="min-w-0 flex-1 truncate text-xs font-extrabold text-[#321E14]">
                    {t.seatNames[row.seat]} · {t.characterNames[row.player.character]}
                    {row.isForfeited ? ` · ${t.groupForfeitedTag}` : ''}
                  </span>
                  <span className="shrink-0 text-[11px] font-bold text-[#5B4435]">
                    {t.homePieces(row.completedPieces)}
                    {row.progressPoints > 0 ? ` · ${row.progressPoints}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {excludedRows.length > 0 && (
            <div className="mt-2.5 pt-2 border-t border-[#321E14]/15">
              <div className="mb-1 text-[10px] font-bold tracking-wide text-[#5B4435]">
                {t.excludedBotsTitle}
              </div>
              <ul className="space-y-1.5" aria-label={t.excludedBotsTitle}>
                {excludedRows.map((row) => (
                  <li
                    key={row.seat}
                    data-seat={row.seat}
                    data-rank="excluded"
                    className={`flex items-center gap-2 rounded-2xl border px-2.5 py-2 ${
                      row.seat === winner
                        ? 'border-[#321E14]/50 bg-[#FAD282]/35'
                        : 'border-[#321E14]/15 bg-[#EFE3CA]/70'
                    }`}
                  >
                    <span className="shrink-0 text-center font-display text-[11px] font-bold text-[#5B4435] min-w-[2.25rem]">
                      —
                    </span>
                    <HorsePiece
                      seat={row.seat}
                      horseId={0}
                      character={row.player.character}
                      size={24}
                      lang={lang}
                    />
                    <span className="min-w-0 flex-1 truncate text-xs font-bold text-[#321E14]">
                      {t.seatNames[row.seat]} · {t.characterNames[row.player.character]}
                      {row.seat === winner ? ` · ${t.finishedFirstTag}` : ` · ${t.rankExcludedTag}`}
                    </span>
                    <span className="shrink-0 text-[11px] font-bold text-[#5B4435]">
                      {t.homePieces(row.completedPieces)}
                      {row.progressPoints > 0 ? ` · ${row.progressPoints}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={onPlayAgain}
              className="flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-2xl border-2 border-[#321E14] bg-[#C43C34] px-3 font-display text-sm font-black text-[#FAF0DC] shadow-toy-sm transition-all hover:-translate-y-0.5 hover:bg-[#A93229] active:translate-y-0.5 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              {t.playAgain}
            </button>
            <button
              type="button"
              onClick={onHome}
              className="flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-2xl border-2 border-[#321E14] bg-[#FAF0DC] px-3 font-display text-sm font-black text-[#321E14] shadow-toy-sm transition-all hover:-translate-y-0.5 hover:bg-[#FAD282] active:translate-y-0.5 cursor-pointer"
            >
              <Home className="h-4 w-4" />
              {t.backHome}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VictoryOverlay;
