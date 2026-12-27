import React, { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Loader2, RotateCcw, Users } from 'lucide-react';
import type { DiceMode } from '../../game/rules.ts';
import { I18N, type Lang } from '../../i18n.ts';
import { extractRoomCode, isValidRoomCode, ONLINE_ENABLED } from './roomCode.ts';

interface RoomLookupState {
  code: string;
  exists: boolean;
  status?: 'LOBBY' | 'PLAYING';
  playersCount?: number;
  openSeats?: number;
}

function isSeatCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4;
}

function normalizeApiBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) return null;
    if (parsed.username || parsed.password) return null;
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

function parseRoomLookupResponse(raw: unknown): Omit<RoomLookupState, 'code'> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.exists !== 'boolean') return null;
  if (!record.exists) return { exists: false };

  let status: 'LOBBY' | 'PLAYING' | undefined;
  if (record.status !== undefined) {
    if (record.status !== 'LOBBY' && record.status !== 'PLAYING') return null;
    status = record.status;
  }

  let playersCount: number | undefined;
  if (record.playersCount !== undefined) {
    if (!isSeatCount(record.playersCount)) return null;
    playersCount = record.playersCount;
  }

  let openSeats: number | undefined;
  if (record.openSeats !== undefined) {
    if (!isSeatCount(record.openSeats)) return null;
    openSeats = record.openSeats;
  }

  return { exists: true, status, playersCount, openSeats };
}

interface OnlineEntryScreenProps {
  lang: Lang;
  playerName: string;
  onChangePlayerName: (name: string) => void;
  joinCodeInput: string;
  onChangeJoinCodeInput: (code: string) => void;
  localDiceMode: DiceMode;
  onChangeLocalDiceMode: (mode: DiceMode) => void;
  onlineError: string | null;
  wsConnecting: boolean;
  serverWaking?: boolean;
  apiBaseUrl?: string;
  resumableRoomCode?: string | null;
  onResumeSavedRoom?: (code: string) => void;
  onClearResumableRoom?: (code: string) => void;
  onCreateRoom: () => void;
  onJoinRoom: () => void;
}

/**
 * Cửa vào phòng online (PreGameScreen 'ONLINE_ENTRY'): đặt tên, chọn luật xúc xắc,
 * tạo phòng hoặc nhập/dán mã phòng. Nội dung đặt trong PreGameShell.
 */
export const OnlineEntryScreen: React.FC<OnlineEntryScreenProps> = ({
  lang,
  playerName,
  onChangePlayerName,
  joinCodeInput,
  onChangeJoinCodeInput,
  localDiceMode,
  onChangeLocalDiceMode,
  onlineError,
  wsConnecting,
  serverWaking = false,
  apiBaseUrl = '',
  resumableRoomCode = null,
  onResumeSavedRoom,
  onClearResumableRoom,
  onCreateRoom,
  onJoinRoom,
}) => {
  const [roomLookup, setRoomLookup] = useState<RoomLookupState | null>(null);
  const [pasteHint, setPasteHint] = useState<string | null>(null);
  const joinInputRef = useRef<HTMLInputElement | null>(null);
  const t = I18N[lang];

  useEffect(() => {
    const clean = joinCodeInput.trim().toUpperCase();
    // Mã đổi (hoặc đang kết nối) thì xoá kết quả cũ để không hiện thông tin của mã trước.
    setRoomLookup(null);
    if (!ONLINE_ENABLED || wsConnecting || !isValidRoomCode(clean)) return;

    const safeBaseUrl = normalizeApiBaseUrl(apiBaseUrl);
    if (safeBaseUrl === null) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`${safeBaseUrl}/api/rooms/${encodeURIComponent(clean)}`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          // 429 means the per-IP lookup budget ran out, not that the room is gone; keep the
          // previous (empty) state so the UI never claims a room does not exist.
          if (res.status === 429) return;
          if (!controller.signal.aborted) {
            setRoomLookup({ code: clean, exists: false });
          }
          return;
        }
        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) return;
        const raw: unknown = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        const validated = parseRoomLookupResponse(raw);
        if (!validated) return;
        setRoomLookup({
          code: clean,
          ...validated,
        });
      } catch {
        // Ignore aborted or transient fetch errors
      }
    }, 240);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [apiBaseUrl, joinCodeInput, wsConnecting]);

  useEffect(() => {
    if (!ONLINE_ENABLED || !resumableRoomCode || !onClearResumableRoom) return;
    const clean = resumableRoomCode.trim().toUpperCase();
    if (!isValidRoomCode(clean)) return;
    const safeBaseUrl = normalizeApiBaseUrl(apiBaseUrl);
    if (safeBaseUrl === null) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    fetch(`${safeBaseUrl}/api/rooms/${encodeURIComponent(clean)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (res.status === 404) {
          onClearResumableRoom(clean);
          return;
        }
        if (!res.ok) return;
        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) return;
        const raw: unknown = await res.json().catch(() => null);
        const validated = parseRoomLookupResponse(raw);
        if (validated && validated.exists === false) {
          onClearResumableRoom(clean);
        }
      })
      .catch(() => {
        // Keep saved credentials on transient offline/network/cold-start errors
      })
      .finally(() => {
        window.clearTimeout(timer);
      });
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [apiBaseUrl, resumableRoomCode, onClearResumableRoom]);

  const handlePasteRoomCode = async () => {
    setPasteHint(null);
    try {
      if (!navigator.clipboard?.readText) {
        setPasteHint(t.pasteFailedHint);
        joinInputRef.current?.focus();
        return;
      }
      const clipText = await navigator.clipboard.readText();
      const extracted = extractRoomCode(clipText);
      if (extracted) {
        onChangeJoinCodeInput(extracted);
      } else {
        setPasteHint(t.pasteFailedHint);
        joinInputRef.current?.focus();
      }
    } catch {
      setPasteHint(t.pasteFailedHint);
      joinInputRef.current?.focus();
    }
  };

  return (
    <div className="mt-5 space-y-5">
      <div>
        <label
          htmlFor="online-player-name"
          className="block text-sm font-bold text-[#321E14]"
        >
          {t.displayNameLabel}
        </label>
        <input
          id="online-player-name"
          type="text"
          maxLength={20}
          value={playerName}
          onChange={(e) => onChangePlayerName(e.target.value)}
          placeholder={t.displayNamePlaceholder}
          className="mt-1.5 w-full h-12 px-4 rounded-2xl border border-[#321E14]/35 bg-[#FFF9ED] text-base sm:text-sm font-bold text-[#321E14] focus:outline-none focus:border-[#321E14]"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs sm:text-sm font-bold text-[#321E14]">{t.diceModeLabel}</span>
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
              {dm === 'two' ? t.twoDiceShort : t.oneDiceLong}
            </button>
          ))}
        </div>
      </div>

      {resumableRoomCode && onResumeSavedRoom && (
        <button
          type="button"
          disabled={wsConnecting}
          onClick={() => onResumeSavedRoom(resumableRoomCode)}
          className="w-full h-12 px-4 rounded-2xl bg-[#C3DCCA] border-2 border-[#321E14] text-[#321E14] font-display font-extrabold text-sm flex items-center justify-center gap-2 hover:bg-[#B2D3BC] disabled:opacity-50 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4 shrink-0" />
          <span className="normal-case">{t.resumeSavedRoomBtn(resumableRoomCode)}</span>
        </button>
      )}

      {wsConnecting && (
        <div
          role="status"
          aria-live="polite"
          data-testid="online-connect-status"
          className={`p-3 rounded-2xl border text-xs text-[#321E14] flex items-start gap-2.5 ${
            serverWaking
              ? 'bg-[#FAD282]/75 border-[#321E14]/45'
              : 'bg-[#E8EFCF] border-[#321E14]/30'
          }`}
        >
          <Loader2 className="w-4 h-4 animate-spin shrink-0 mt-0.5 text-[#321E14]" />
          <div className="min-w-0">
            <div className="font-bold">
              {serverWaking ? t.wakingServerTitle : t.connectingRoomStatus}
            </div>
            {serverWaking && (
              <p className="mt-0.5 text-[11px] font-medium text-[#321E14]/85 leading-relaxed">
                {t.wakingServerDesc}
              </p>
            )}
          </div>
        </div>
      )}

      {onlineError && (
        <div
          role="alert"
          className="p-3 rounded-2xl bg-[#FAB4B4]/45 border border-[#F15F57] text-xs font-bold text-[#321E14]"
        >
          {onlineError}
        </div>
      )}

      {pasteHint && (
        <div className="p-3 rounded-2xl bg-[#FAD282]/55 border border-[#321E14]/35 text-xs font-bold text-[#321E14]">
          {pasteHint}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          disabled={wsConnecting}
          onClick={onCreateRoom}
          className="h-12 sm:h-14 px-5 rounded-2xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] font-display font-extrabold text-sm flex items-center justify-center gap-2 hover:bg-[#A93229] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {wsConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
          {t.createRoom}
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!wsConnecting && isValidRoomCode(joinCodeInput)) onJoinRoom();
          }}
          className="flex flex-col min-[380px]:flex-row items-stretch gap-2"
        >
          <div className="relative flex-1 min-w-0 flex items-center">
            <input
              ref={joinInputRef}
              type="text"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              value={joinCodeInput}
              onChange={(e) => {
                setPasteHint(null);
                onChangeJoinCodeInput(extractRoomCode(e.target.value));
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData?.getData('text');
                if (pasted) {
                  e.preventDefault();
                  setPasteHint(null);
                  onChangeJoinCodeInput(extractRoomCode(pasted));
                }
              }}
              placeholder={t.roomCodePlaceholder}
              aria-label={t.roomCodeAria}
              className="w-full h-12 sm:h-14 pl-3.5 pr-12 rounded-2xl border border-[#321E14]/35 bg-[#FFF9ED] font-mono text-base sm:text-sm font-bold tracking-wider text-[#321E14] placeholder:font-sans placeholder:font-semibold placeholder:tracking-normal placeholder:text-xs sm:placeholder:text-sm placeholder:text-[#5B4435]/75 focus:outline-none focus:border-[#321E14]"
            />
            <button
              type="button"
              onClick={() => void handlePasteRoomCode()}
              aria-label={t.pasteRoomCode}
              title={t.pasteRoomCode}
              className="absolute right-1.5 w-9 h-9 rounded-xl bg-[#E8EFCF] border border-[#321E14]/25 text-[#321E14] flex items-center justify-center hover:bg-[#FAD282] cursor-pointer shrink-0"
            >
              <ClipboardPaste className="w-4 h-4" />
            </button>
          </div>
          <button
            type="submit"
            disabled={wsConnecting || !isValidRoomCode(joinCodeInput)}
            className="h-12 sm:h-14 px-5 rounded-2xl bg-[#321E14] text-[#FAF0DC] font-bold text-sm hover:bg-[#492C1E] disabled:opacity-45 cursor-pointer shrink-0 whitespace-nowrap"
          >
            {wsConnecting ? (
              <Loader2 className="w-4 h-4 animate-spin mx-auto" />
            ) : (
              t.joinRoom
            )}
          </button>
        </form>
      </div>

      {roomLookup && (
        <div
          className={`text-xs font-bold px-3.5 py-2.5 rounded-2xl border ${
            roomLookup.exists
              ? 'bg-[#C3DCCA]/65 border-[#321E14]/30 text-[#321E14]'
              : 'bg-[#FAB4B4]/40 border-[#F15F57]/60 text-[#321E14]'
          }`}
        >
          {!roomLookup.exists
            ? t.roomLookupMissing
            : roomLookup.status === 'PLAYING'
              ? t.roomLookupPlaying
              : t.roomLookupFound(roomLookup.playersCount ?? 1, roomLookup.openSeats ?? 0)}
        </div>
      )}
    </div>
  );
};

export default OnlineEntryScreen;
