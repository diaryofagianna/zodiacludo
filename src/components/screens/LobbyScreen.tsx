import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Play, Share2, Trash2 } from 'lucide-react';
import { CLOCKWISE_SEATS, type SeatIndex } from '../../game/boardGeometry.ts';
import type { CharacterId } from '../../game/characters.ts';
import type { RoomSnapshot, StartingSeatMode, TurnTimerSeconds } from '../../game/protocol.ts';
import type { BotDifficulty, DiceMode, SeatControl } from '../../game/rules.ts';
import { I18N, type Lang } from '../../i18n.ts';
import { CharacterSelector } from '../CharacterSelector.tsx';
import {
  ConnectionStatusBadge,
  type ConnectionStatus,
} from '../ConnectionStatusBadge.tsx';
import { HorsePiece } from '../HorsePiece.tsx';
import { SeatShapeBadge } from '../SeatShapeBadge.tsx';

interface LobbyScreenProps {
  lang: Lang;
  room: RoomSnapshot;
  myClientId: string;
  mySeat: SeatIndex | null;
  seatCharacters: Record<SeatIndex, CharacterId>;
  onlineError: string | null;
  connectionStatus?: ConnectionStatus;
  onClaimSeat: (seat: SeatIndex) => void;
  onConfigureRoomSeat: (seat: SeatIndex, control: SeatControl) => void;
  onSetRoomSeatCharacter: (seat: SeatIndex, character: CharacterId) => void;
  onSetRoomDiceMode: (mode: DiceMode) => void;
  onSetRoomSettings?: (settings: {
    turnTimerSeconds?: TurnTimerSeconds;
    startingSeatMode?: StartingSeatMode;
    seatBotDifficulty?: Partial<Record<SeatIndex, BotDifficulty>>;
  }) => void;
  onSetRoomReady?: (ready: boolean) => void;
  onDeleteRoom?: () => void;
  onStartOnline: () => void;
}

/**
 * Phòng chờ trực tuyến (PreGameScreen 'LOBBY'): mã mời, chọn ghế, linh vật,
 * luật xúc xắc, thời gian mỗi lượt, ghế đi trước và nút bắt đầu / sẵn sàng.
 * Nội dung đặt trong PreGameShell; chỉ có dữ liệu khi lớp mạng online được bật.
 */
const LobbyScreen: React.FC<LobbyScreenProps> = ({
  lang,
  room,
  myClientId,
  mySeat,
  seatCharacters,
  onlineError,
  connectionStatus,
  onClaimSeat,
  onConfigureRoomSeat,
  onSetRoomSeatCharacter,
  onSetRoomDiceMode,
  onSetRoomSettings,
  onSetRoomReady,
  onDeleteRoom,
  onStartOnline,
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const copiedCodeTimerRef = useRef<number | null>(null);
  const t = I18N[lang];
  const isHost = room.hostClientId === myClientId;
  const myReady = mySeat !== null ? Boolean(room.seats[mySeat]?.ready) : false;
  const startingSeatMode: StartingSeatMode = room.startingSeatMode ?? 'random';
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      if (copiedCodeTimerRef.current !== null) window.clearTimeout(copiedCodeTimerRef.current);
    },
    []
  );

  const handleCopyInvite = async () => {
    if (!navigator.clipboard?.writeText) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      return;
    }
    setCopied(true);
    if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copiedTimerRef.current = null;
    }, 1800);
  };

  const handleCopyCode = async () => {
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(room.roomCode);
    } catch {
      return;
    }
    setCopiedCode(true);
    if (copiedCodeTimerRef.current !== null) window.clearTimeout(copiedCodeTimerRef.current);
    copiedCodeTimerRef.current = window.setTimeout(() => {
      setCopiedCode(false);
      copiedCodeTimerRef.current = null;
    }, 1800);
  };

  const handleNativeShare = () => {
    if (!canNativeShare) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
    navigator
      .share({
        title: t.brandTitle,
        text: `${t.inviteCodeLabel}: ${room.roomCode}`,
        url,
      })
      .catch(() => {});
  };

  // `classic` được miễn khoá (adr-0039) — nhiều ghế có thể cùng dùng ngựa mặc định.
  const takenCharacters = new Set<CharacterId>(
    CLOCKWISE_SEATS.filter((s) => room.seats[s].control !== 'off')
      .map((s) => room.seats[s].character ?? seatCharacters[s])
      .filter((character) => character !== 'classic')
  );

  return (
    <div className="mt-4 sm:mt-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5 p-3.5 rounded-2xl bg-[#FAD282]/55 border border-[#321E14]/35">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#5B4435]">{t.inviteCodeLabel}</span>
            {connectionStatus && (
              <ConnectionStatusBadge lang={lang} status={connectionStatus} compact />
            )}
          </div>
          <div className="font-mono text-xl sm:text-2xl font-extrabold tracking-widest text-[#321E14]">
            {room.roomCode}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="h-11 px-3.5 rounded-2xl bg-[#FAF0DC] border border-[#321E14]/40 text-[#321E14] text-xs font-bold flex items-center gap-1.5 hover:bg-[#FFF9ED] cursor-pointer whitespace-nowrap"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedCode ? t.copiedCodeOnly : t.copyCodeOnly}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="h-11 px-3.5 rounded-2xl bg-[#321E14] text-[#FAF0DC] text-xs font-bold flex items-center gap-1.5 hover:bg-[#492C1E] cursor-pointer whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-[#C3DCCA]" />
                {t.copiedInvite}
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                {t.copyInvite}
              </>
            )}
          </button>
          {canNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              aria-label={t.shareInviteNative}
              className="h-11 px-3.5 rounded-2xl bg-[#F15F57] border border-[#321E14] text-[#FAF0DC] text-xs font-bold flex items-center gap-1.5 hover:bg-[#DF4E46] cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              {t.shareInviteNative}
            </button>
          )}
        </div>
      </div>

      {onlineError && (
        <div
          role="alert"
          className="p-3 rounded-2xl bg-[#FAB4B4]/45 border border-[#F15F57] text-xs font-bold text-[#321E14]"
        >
          {onlineError}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {CLOCKWISE_SEATS.map((seat) => {
          const info = room.seats[seat];
          const seatName = t.seatNames[seat];
          const isMine = mySeat === seat;
          const isSeatHost =
            Boolean(info.occupantClientId) && info.occupantClientId === room.hostClientId;
          const canClaim = !info.occupantClientId && info.control !== 'off';

          return (
            <div
              key={seat}
              className={`p-3 rounded-2xl border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                isMine
                  ? 'bg-[#C3DCCA] border-[#321E14]'
                  : 'bg-[#FFF9ED] border-[#321E14]/25'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <HorsePiece
                  seat={seat}
                  horseId={0}
                  character={info.character ?? seatCharacters[seat]}
                  size={32}
                  lang={lang}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#321E14] min-w-0">
                    <SeatShapeBadge seat={seat} size={12} />
                    <span className="truncate">
                      {info.name} {isMine ? t.youTag : ''}
                      {isSeatHost ? ` · ${t.hostTag}` : ''}
                    </span>
                  </div>
                  <div className="text-xs text-[#5B4435] truncate">
                    {seatName} · {t.characterNames[info.character ?? seatCharacters[seat]]} ·{' '}
                    {info.occupantClientId
                      ? info.connected
                        ? // Chủ phòng không có nút sẵn sàng nên luôn hiển thị đã sẵn sàng.
                          isSeatHost || info.ready
                          ? t.lobbyPlayerReady
                          : t.lobbyPlayerNotReady
                        : t.statusReconnecting
                      : info.control === 'bot'
                        ? t.statusBot
                        : info.control === 'off'
                          ? t.statusClosed
                          : t.statusWaiting}
                  </div>
                </div>
              </div>

              {((canClaim && !isMine) || (isHost && !info.occupantClientId)) && (
                <div className="flex items-center justify-end gap-1.5 shrink-0">
                  {canClaim && !isMine && (
                    <button
                      type="button"
                      onClick={() => onClaimSeat(seat)}
                      className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#FAF0DC] border border-[#321E14]/45 text-xs font-bold text-[#321E14] hover:bg-[#FAD282] cursor-pointer whitespace-nowrap"
                    >
                      {t.chooseSeat}
                    </button>
                  )}
                  {isHost && !info.occupantClientId && info.control === 'bot' && onSetRoomSettings && (
                    <button
                      type="button"
                      onClick={() =>
                        onSetRoomSettings({
                          seatBotDifficulty: {
                            [seat]: (info.botDifficulty ?? 'smart') === 'smart' ? 'casual' : 'smart',
                          },
                        })
                      }
                      className="min-h-[44px] px-2.5 py-1.5 rounded-xl bg-[#FAD282]/75 border border-[#321E14]/25 text-[11px] font-bold text-[#321E14] hover:bg-[#FAD282] cursor-pointer whitespace-nowrap"
                    >
                      {(info.botDifficulty ?? 'smart') === 'smart' ? t.botSmart : t.botCasual}
                    </button>
                  )}
                  {isHost && !info.occupantClientId && (
                    <button
                      type="button"
                      onClick={() =>
                        onConfigureRoomSeat(
                          seat,
                          info.control === 'human'
                            ? 'bot'
                            : info.control === 'bot'
                              ? 'off'
                              : 'human'
                        )
                      }
                      className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#E8EFCF] border border-[#321E14]/25 text-xs font-bold text-[#321E14] hover:bg-[#FAD282] cursor-pointer whitespace-nowrap"
                    >
                      {info.control === 'human'
                        ? t.seatWaitShort
                        : info.control === 'bot'
                          ? t.seatBotShort
                          : t.seatOffShort}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex justify-center pt-1">
        <CharacterSelector
          lang={lang}
          seatCharacters={{
            0: room.seats[0].character ?? seatCharacters[0],
            1: room.seats[1].character ?? seatCharacters[1],
            2: room.seats[2].character ?? seatCharacters[2],
            3: room.seats[3].character ?? seatCharacters[3],
          }}
          disabledCharacters={takenCharacters}
          canEditSeat={(seat) => isHost || room.seats[seat].occupantClientId === myClientId}
          onSelectCharacter={onSetRoomSeatCharacter}
        />
      </div>

      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#5B4435]">{t.diceModeLabel}</span>
          {isHost ? (
            <div className="flex items-center gap-1 p-1 bg-[#E8EFCF] border border-[#321E14]/25 rounded-xl">
              {(['two', 'one'] as DiceMode[]).map((dm) => (
                <button
                  key={dm}
                  type="button"
                  onClick={() => onSetRoomDiceMode(dm)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                    room.diceMode === dm ? 'bg-[#321E14] text-[#FAF0DC]' : 'text-[#321E14]'
                  }`}
                >
                  {dm === 'two' ? t.twoDiceShort : t.oneDice}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs font-bold text-[#321E14]">
              {room.diceMode === 'two' ? t.twoDiceTrad : t.oneDice}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#5B4435]">{t.turnTimerLabel}</span>
          {isHost && onSetRoomSettings ? (
            <div className="flex items-center gap-1 p-1 bg-[#E8EFCF] border border-[#321E14]/25 rounded-xl">
              {([20, 30, 60] as TurnTimerSeconds[]).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onSetRoomSettings({ turnTimerSeconds: sec })}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                    (room.turnTimerSeconds ?? 30) === sec
                      ? 'bg-[#321E14] text-[#FAF0DC]'
                      : 'text-[#321E14]'
                  }`}
                >
                  {t.turnTimerSec(sec)}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs font-bold text-[#321E14]">
              {t.turnTimerSec(room.turnTimerSeconds ?? 30)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#5B4435]">{t.startingSeatLabel}</span>
          {isHost && onSetRoomSettings ? (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E8EFCF] border border-[#321E14]/25 rounded-xl">
              <button
                type="button"
                onClick={() => onSetRoomSettings({ startingSeatMode: 'random' })}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                  startingSeatMode === 'random'
                    ? 'bg-[#321E14] text-[#FAF0DC]'
                    : 'text-[#321E14]'
                }`}
              >
                {t.startingSeatRandom}
              </button>
              {CLOCKWISE_SEATS.filter((s) => room.seats[s].control !== 'off').map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSetRoomSettings({ startingSeatMode: s })}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                    startingSeatMode === s
                      ? 'bg-[#321E14] text-[#FAF0DC]'
                      : 'text-[#321E14]'
                  }`}
                >
                  {t.seatShortNames[s]}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs font-bold text-[#321E14]">
              {startingSeatMode === 'random'
                ? t.startingSeatRandom
                : t.seatNames[startingSeatMode]}
            </span>
          )}
        </div>
      </div>

      {isHost ? (
        <div className="space-y-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onStartOnline}
            className="w-full h-14 px-6 rounded-2xl bg-[#F15F57] border border-[#321E14] text-[#FAF0DC] font-display font-extrabold text-base flex items-center justify-center gap-2 hover:bg-[#DF4E46] cursor-pointer whitespace-nowrap"
          >
            <Play className="w-5 h-5 fill-current" />
            {t.startMatch}
          </button>
          {onDeleteRoom &&
            (confirmDelete ? (
              <div className="p-3 rounded-2xl bg-[#FAB4B4]/45 border border-[#F15F57] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#321E14]">{t.deleteRoomConfirmTitle}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="h-9 px-3 rounded-xl bg-[#FAF0DC] border border-[#321E14]/35 text-xs font-bold text-[#321E14] cursor-pointer"
                  >
                    {t.cancelBtn}
                  </button>
                  <button
                    type="button"
                    onClick={onDeleteRoom}
                    className="h-9 px-3 rounded-xl bg-[#F15F57] border border-[#321E14] text-xs font-extrabold text-[#FAF0DC] cursor-pointer"
                  >
                    {t.deleteRoomConfirmBtn}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="w-full h-10 px-4 rounded-xl border border-[#321E14]/30 text-[#5B4435] hover:bg-[#FAB4B4]/35 hover:text-[#321E14] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t.deleteRoomBtn}
              </button>
            ))}
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {mySeat !== null && onSetRoomReady && (
            <button
              type="button"
              onClick={() => onSetRoomReady(!myReady)}
              aria-pressed={myReady}
              className={`h-12 px-5 rounded-2xl border-2 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap transition-colors ${
                myReady
                  ? 'bg-[#C3DCCA] border-[#227D6B] text-[#321E14]'
                  : 'bg-[#F15F57] border-[#321E14] text-[#FAF0DC] hover:bg-[#DF4E46]'
              }`}
            >
              <Check className="w-4 h-4" />
              {myReady ? t.lobbyNotReadyBtn : t.lobbyReadyBtn}
            </button>
          )}
          <div className="flex-1 py-3 px-4 rounded-2xl bg-[#FAD282] border border-[#321E14]/35 text-center text-sm font-bold text-[#321E14]">
            {t.waitingForHost}
          </div>
        </div>
      )}
    </div>
  );
};

export default LobbyScreen;
