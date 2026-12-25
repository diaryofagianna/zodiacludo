import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BootScreen } from './components/BootScreen.tsx';
import { PauseModal, VictoryModal } from './components/GameModals.tsx';
import PlayingHud from './components/PlayingHud.tsx';
import { RecordsModal, type RecordsTab } from './components/RecordsModal.tsx';
import { AccountModal } from './components/AccountModal.tsx';
import { ReplayModal } from './components/ReplayModal.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import { OnboardingModal } from './components/OnboardingModal.tsx';
import { hasSeenOnboarding, markOnboardingSeen } from './onboarding/onboarding.ts';
import { MascotExportModal } from './components/MascotExportModal.tsx';
import { BoardFallback, type SceneFallbackReason } from './components/BoardFallback.tsx';
import { ScreenOverlays } from './components/ScreenOverlays.tsx';
import { OnlineEntryScaffold } from './components/screens/OnlineEntryScaffold.tsx';
import { extractRoomCode, isValidRoomCode, type PreGameScreen } from './components/screens/roomCode.ts';
import { authClient } from './game/authClient.ts';
import { buildOnlineReplay, fetchOnlineReplay } from './game/onlineReplay.ts';
import { serverStandingsToRows } from './game/onlineStandings.ts';
import { ONLINE_API_BASE, ONLINE_ENABLED, ONLINE_WS_BASE } from './game/onlineConfig.ts';
import { useOnlineRoom } from './hooks/useOnlineRoom.ts';
import { useFocusTrap } from './hooks/useFocusTrap.ts';
import { buildOnlineMoveMessage } from './game/onlineCommands.ts';
import type { GameState } from './game/rules.ts';
import type { ProtocolSnapshotPayload } from './game/protocol.ts';
import { SetupScreen, DEFAULT_SETUP, seatsForPlayers, type SetupConfig } from './components/SetupScreen.tsx';
import { HorsePiece } from './components/HorsePiece.tsx';
import { SeatShapeBadge } from './components/SeatShapeBadge.tsx';
import {
  DEFAULT_SEAT_CHARACTERS,
  readStoredCharacters,
  writeStoredCharacters,
  type CharacterId,
} from './game/characters.ts';
import { CLOCKWISE_SEATS, SEAT_THEMES, type SeatIndex } from './game/boardGeometry.ts';
import { loadOrCreateGuestId } from './game/guestId.ts';
import {
  PROFILE_STORAGE_KEY,
  hasReplayData,
  loadPlayerProfile,
  savePlayerProfile,
  type MatchRecord,
  type PlayerProfile,
} from './game/playerProfile.ts';
import {
  createGame,
  legalMoves,
  type BotDifficulty,
  type PlayerConfig,
  type SeatConfig,
} from './game/rules.ts';
import { groupMovesByDestination, useGameSession } from './hooks/useGameSession.ts';
import {
  HTML_LANG,
  I18N,
  createLocalizedPlayers,
  isDefaultPlayerName,
  normalizeLang,
  type Lang,
} from './i18n.ts';
import type { SceneMode } from './scene/ThreeBoardCanvas.tsx';
import { soundFx } from './utils/sound.ts';
import {
  readStoredQualityTier,
  writeStoredQualityTier,
  type QualityTier,
} from './perf/qualityGovernor.ts';

const LazyThreeBoardCanvas = lazy(() => import('./scene/ThreeBoardCanvas.tsx'));

type Screen =
  | 'boot'
  | 'home'
  | 'mode'
  | 'local_setup'
  | 'online_entry'
  | 'lobby'
  | 'setup'
  | 'playing'
  | 'victory';

const LANG_STORAGE_KEY = 'zodiacludo.lang';
const TURN_HANDOFF_KEY = 'zodiacludo.turnHandoff';
const SOUND_STORAGE_KEY = 'zodiacludo.soundOn';
const CAMERA_LOCK_STORAGE_KEY = 'zodiacludo.cameraLocked';

function readInitialLang(): Lang {
  try {
    return normalizeLang(window.localStorage.getItem(LANG_STORAGE_KEY));
  } catch {
    return 'vn';
  }
}

function readInitialTurnHandoff(): boolean {
  try {
    return window.localStorage.getItem(TURN_HANDOFF_KEY) === '1';
  } catch {
    return false;
  }
}

function readInitialSoundOn(): boolean {
  try {
    return window.localStorage.getItem(SOUND_STORAGE_KEY) !== '0';
  } catch {
    return !soundFx.muted;
  }
}

function readInitialCameraLocked(): boolean {
  try {
    return window.localStorage.getItem(CAMERA_LOCK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>('boot');
  const [lang, setLang] = useState<Lang>(readInitialLang);
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    const initial = readInitialSoundOn();
    soundFx.setMuted(!initial);
    return initial;
  });
  const [setup, setSetup] = useState<SetupConfig>(DEFAULT_SETUP);
  const [seatCharacters, setSeatCharacters] = useState<Record<SeatIndex, CharacterId>>(
    readStoredCharacters
  );
  const [localPlayers, setLocalPlayers] = useState<Record<SeatIndex, PlayerConfig>>(() =>
    createLocalizedPlayers(readInitialLang(), readStoredCharacters())
  );
  const [turnHandoffEnabled, setTurnHandoffEnabled] = useState<boolean>(readInitialTurnHandoff);
  const [playerName, setPlayerName] = useState<string>(
    () => I18N[readInitialLang()].defaultOnlinePlayer
  );
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [onlineError, setOnlineError] = useState<string | null>(null);

  const [cameraResetSignal, setCameraResetSignal] = useState(0);
  const [exportImageSignal, setExportImageSignal] = useState(0);
  const [zoomSignal, setZoomSignal] = useState<{ dir: 'in' | 'out'; seq: number } | null>(null);
  const [cameraLocked, setCameraLocked] = useState<boolean>(readInitialCameraLocked);
  // req-cli-006: graphics tier (stored per device; the 3D runtime can lower it on slow frames).
  const [qualityTier, setQualityTier] = useState<QualityTier>(() => {
    try {
      return readStoredQualityTier(window.localStorage) ?? 'high';
    } catch {
      return 'high';
    }
  });
  const [pauseOpen, setPauseOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [profile, setProfile] = useState<PlayerProfile>(loadPlayerProfile);
  const [rulesOpen, setRulesOpen] = useState(false);
  // req-prod-007: show the three-step guide on first visit until skipped or finished.
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    try {
      return !hasSeenOnboarding(window.localStorage);
    } catch {
      return true;
    }
  });
  const [onboardingStep, setOnboardingStep] = useState(0);
  const [mascotExportOpen, setMascotExportOpen] = useState(false);
  const [recordsTab, setRecordsTab] = useState<RecordsTab | null>(null);
  const [replayMatch, setReplayMatch] = useState<MatchRecord | null>(null);
  const [onlineReplay, setOnlineReplay] = useState<MatchRecord | null>(null);
  const [onlineReplayUnavailable, setOnlineReplayUnavailable] = useState(false);
  const [sceneIssue, setSceneIssue] = useState<SceneFallbackReason | null>(null);
  const [sceneRetryKey, setSceneRetryKey] = useState(0);
  const [accountOpen, setAccountOpen] = useState(false);
  const t = I18N[lang];

  const handleSessionStarted = useCallback(() => {
    setReplayMatch(null);
    setCameraLocked(false);
    setPauseOpen(false);
    setLogOpen(false);
    setSceneIssue(null);
    setScreen('playing');
  }, []);

  const handleOpenOnboarding = useCallback(() => {
    setOnboardingStep(0);
    setOnboardingOpen(true);
  }, []);

  const handleCloseOnboarding = useCallback(() => {
    setOnboardingOpen(false);
    try {
      markOnboardingSeen(window.localStorage);
    } catch {
      /* private browsing: the guide simply repeats on the next visit */
    }
  }, []);

  const handleSelectQuality = useCallback((tier: QualityTier) => {
    setQualityTier(tier);
    try {
      writeStoredQualityTier(window.localStorage, tier);
    } catch {
      /* ignore */
    }
  }, []);

  // Automatic changes are already persisted by the 3D runtime; just reflect them in the UI.
  const handleQualityTierChange = useCallback((tier: QualityTier) => {
    setQualityTier(tier);
  }, []);

  const handleVictory = useCallback(() => {
    setScreen('victory');
  }, []);

  const session = useGameSession({
    isPlayingScreen: screen === 'playing',
    pauseOpen,
    turnHandoffEnabled,
    onVictory: handleVictory,
    onRecordMatch: setProfile,
    onSessionStarted: handleSessionStarted,
  });

  const {
    game,
    matchKind,
    moves,
    canHumanAct,
    selectedHorse,
    setSelectedHorse,
    selectedDieFilter,
    setSelectedDieFilter,
    keyboardMoveIndex,
    setKeyboardMoveIndex,
    ambiguousMoves,
    setAmbiguousMoves,
    rollSignal,
    matchLogs,
    kicksBySeat,
    handoffPendingSeat,
    clearHandoff,
    lastMatchRecord,
    launchGame,
    resetSession,
    handleRoll: localHandleRoll,
    handleSelectHorse,
    handleExecuteMove: localHandleExecuteMove,
    handleAmbiguousMove: localHandleAmbiguousMove,
  } = session;

  const handoffRef = useRef<HTMLDivElement>(null);
  const dicePickerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(screen === 'playing' && handoffPendingSeat !== null, handoffRef);
  useFocusTrap(ambiguousMoves !== null, dicePickerRef);

  // --- online (v1.1) -------------------------------------------------------
  const [onlineGame, setOnlineGame] = useState<GameState | null>(null);
  // Legal moves for the online match (the 3D board and keyboard shortcuts read this
  // instead of the local session's moves while a server-authoritative match is live).
  const onlineMoves = useMemo(() => (onlineGame ? legalMoves(onlineGame) : []), [onlineGame]);
  const [onlineRollId, setOnlineRollId] = useState('');
  // Giá trị chat được ghi nhưng chưa hiển thị ở đâu khác ngoài cửa sổ chat;
  // chỉ giữ setter để tích luỹ lịch sử (getter không được đọc).
  const [, setOnlineChat] = useState<string[]>([]);
  const [onlineChatInput, setOnlineChatInput] = useState('');
  const [chatOpen, setChatOpen] = useState(false);

  const handleOnlineSnapshot = useCallback((snapshot: ProtocolSnapshotPayload) => {
    if (snapshot.gameState) {
      setOnlineGame(snapshot.gameState);
      setOnlineRollId(snapshot.activeRollId ?? '');
      setScreen((prev) => (prev === 'lobby' || prev === 'online_entry' ? 'playing' : prev));
    }
  }, []);

  const online = useOnlineRoom({
    wsBaseUrl: ONLINE_WS_BASE,
    apiBaseUrl: ONLINE_API_BASE,
    playerName,
    onGameState: handleOnlineSnapshot,
  });

  // v1.2 ac-27: fetch the participant-gated server replay once `matchended` arrives,
  // reconstruct ReplayEvent[] with the same rulesVersion and let the player watch it.
  // Kept out of `replayMatch` so the results screen is what appears at the end of a match.
  useEffect(() => {
    if (!online.lastMatchEnded || !ONLINE_API_BASE) return;
    const matchId = online.getMatchId();
    if (!matchId) return;
    let cancelled = false;
    setOnlineReplay(null);
    setOnlineReplayUnavailable(false);
    void fetchOnlineReplay(ONLINE_API_BASE, matchId, { attempts: 5, delayMs: 300 }).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setOnlineReplayUnavailable(true);
        return;
      }
      const rebuilt = buildOnlineReplay(result.match, result.events, online.mySeat);
      if (rebuilt?.verified) setOnlineReplay(rebuilt.record);
      else setOnlineReplayUnavailable(true);
    });
    return () => {
      cancelled = true;
    };
  }, [online.lastMatchEnded, online.mySeat]);

  const handleCreateRoom = useCallback(() => {
    if (!ONLINE_ENABLED || !ONLINE_WS_BASE) {
      setOnlineError(I18N[lang].wsConnectError);
      return;
    }
    online.clearResumableRoom();
    online.createRoom(setup.diceMode, seatCharacters);
    setOnlineError(null);
  }, [lang, online, seatCharacters, setup.diceMode]);

  const handleJoinRoom = useCallback(() => {
    if (!ONLINE_ENABLED || !ONLINE_WS_BASE) {
      setOnlineError(I18N[lang].wsConnectError);
      return;
    }
    const code = extractRoomCode(joinCodeInput);
    if (!isValidRoomCode(code)) {
      setOnlineError(I18N[lang].wsConnectError);
      return;
    }
    online.joinRoom(code);
    setOnlineError(null);
  }, [joinCodeInput, lang, online]);

  useEffect(() => {
    if (online.error) setOnlineError(online.error);
  }, [online.error]);

  // Once the server sends `welcome` the room snapshot exists; move from entry to lobby.
  useEffect(() => {
    if (ONLINE_ENABLED && online.room && (screen === 'online_entry')) {
      setScreen('lobby');
    }
  }, [online.room, screen]);

  const handleClaimSeat = useCallback(
    (seat: SeatIndex) => {
      online.send({ v: 2, type: 'claimseat', cmdId: '', seat });
    },
    [online]
  );
  const handleSetReady = useCallback(
    (ready: boolean) => {
      void ready;
      const mySeat = online.mySeat ?? 0;
      const character =
        online.room?.seats[mySeat]?.character ?? seatCharacters[mySeat] ?? 'classic';
      online.send({ v: 2, type: 'ready', cmdId: '', characterId: character });
    },
    [online, seatCharacters]
  );
  const handleSetRoomSeatCharacter = useCallback(
    (seat: SeatIndex, character: CharacterId) => {
      setSeatCharacters((prev) => ({ ...prev, [seat]: character }));
      online.send({ v: 2, type: 'setcharacter', cmdId: '', seat, characterId: character });
    },
    [online]
  );
  const handleSetRoomSettings = useCallback(
    (settings: import('./game/protocol.ts').RoomSettingsPatch) => {
      online.send({ v: 2, type: 'updatesettings', cmdId: '', settings });
    },
    [online]
  );
  const handleSetRoomDiceMode = useCallback(
    (mode: import('./game/rules.ts').DiceMode) => {
      online.send({ v: 2, type: 'updatesettings', cmdId: '', settings: { diceMode: mode } });
    },
    [online]
  );
  const handleStartOnline = useCallback(() => {
    // Host has no ready toggle in the lobby (docs/31: every human seat must be ready
    // before `startmatch`), so the host is marked ready here with its current mascot
    // before sending the start command on the same socket.
    const hostSeat = online.mySeat ?? 0;
    const character = online.room?.seats[hostSeat]?.character ?? 'classic';
    online.send({ v: 2, type: 'ready', cmdId: '', characterId: character });
    online.send({ v: 2, type: 'startmatch', cmdId: '' });
  }, [online]);
  const handleLeaveRoom = useCallback(() => {
    online.send({ v: 2, type: 'leave', cmdId: '' });
    online.disconnect();
    setOnlineGame(null);
    setOnlineReplay(null);
    setScreen('home');
  }, [online]);
  const handleSendChat = useCallback(
    (textArg?: string, quick = false) => {
      const text = (textArg ?? onlineChatInput).trim();
      if (!text) return;
      online.send({ v: 2, type: 'chat', cmdId: '', text });
      setOnlineChat((prev) => [...prev.slice(-29), text]);
      if (!quick) setOnlineChatInput('');
    },
    [online, onlineChatInput],
  );

  const handleReportChat = useCallback(
    (messageSeq: number) => {
      online.send({ v: 2, type: 'report', cmdId: '', seq: messageSeq, reason: 'chat' });
    },
    [online],
  );

  const [copiedRoomLink, setCopiedRoomLink] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const seenChatCountRef = useRef(0);

  const handleTakeControl = useCallback(() => {
    const epoch = online.room?.seats[online.mySeat ?? 0]?.controllerEpoch ?? 0;
    online.send({ v: 2, type: 'take_control', cmdId: '', controllerEpoch: epoch });
  }, [online]);

  const handleCopyRoomLink = useCallback(() => {
    const code = online.room?.roomCode;
    if (!code) return;
    const link = `${window.location.origin}${window.location.pathname}?room=${code}`;
    const done = () => {
      setCopiedRoomLink(true);
      window.setTimeout(() => setCopiedRoomLink(false), 1600);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(link).then(done).catch(() => {});
      return;
    }
    try {
      const area = document.createElement('textarea');
      area.value = link;
      document.body.appendChild(area);
      area.select();
      if (document.execCommand('copy')) done();
      area.remove();
    } catch {
      // clipboard bị chặn: không hiện "đã sao chép"
    }
  }, [online.room?.roomCode]);

  // Đếm tin chat mới khi khung chat đóng; mở chat thì reset.
  useEffect(() => {
    const chat = online.room?.chat ?? [];
    if (chatOpen) {
      seenChatCountRef.current = chat.length;
      setUnreadChat(0);
      return;
    }
    const fresh = Math.max(0, chat.length - seenChatCountRef.current);
    if (fresh > 0) {
      seenChatCountRef.current = chat.length;
      setUnreadChat((count) => count + fresh);
    }
  }, [online.room?.chat, chatOpen]);

  const handleOnlineRoll = useCallback(() => {
    const epoch = online.room?.seats[online.mySeat ?? 0]?.controllerEpoch ?? 0;
    soundFx.unlock();
    online.send({ v: 2, type: 'roll', cmdId: '', controllerEpoch: epoch });
  }, [online]);

  const handleOnlineMove = useCallback(
    (move: import('./game/rules.ts').MoveOption) => {
      const epoch = online.room?.seats[online.mySeat ?? 0]?.controllerEpoch ?? 0;
      // Wire `pieceId` is seat*4 + horseId (`move.pieceId`), not the seat-local horseId.
      online.send(
        buildOnlineMoveMessage({ move, rollId: onlineRollId, controllerEpoch: epoch, cmdId: '' })
      );
    },
    [online, onlineRollId]
  );

  // Unified handlers: online commands go to the server; the server snapshot is the
  // only source of game state in an online match. Local/bot play keeps the engine path.
  const handleRoll = useCallback(() => {
    if (onlineGame) {
      // The dice rattle is played by useOnlineRoom when the server confirms the roll
      // (any seat); localHandleRoll would play it once more on this click.
      handleOnlineRoll();
      return;
    }
    localHandleRoll();
  }, [handleOnlineRoll, localHandleRoll, onlineGame]);

  const handleExecuteMove = useCallback(
    (move: import('./game/rules.ts').MoveOption) => {
      if (onlineGame) {
        handleOnlineMove(move);
        setSelectedHorse(null);
        setSelectedDieFilter(null);
        setAmbiguousMoves(null);
      } else {
        localHandleExecuteMove(move);
      }
    },
    [handleOnlineMove, localHandleExecuteMove, onlineGame, setAmbiguousMoves, setSelectedDieFilter, setSelectedHorse]
  );

  const handleAmbiguousMove = useCallback(
    (options: import('./game/rules.ts').MoveOption[]) => {
      if (onlineGame) {
        if (options.length > 0) handleExecuteMove(options[0]);
        return;
      }
      localHandleAmbiguousMove(options);
    },
    [handleExecuteMove, localHandleAmbiguousMove, onlineGame]
  );

  /**
   * Unified horse tap handler (local/bot and online):
   * - one destination pad for that horse -> move immediately (no extra tap);
   * - two or more destination pads -> keep the horse selected so the player taps
   *   the destination cell on the board (or picks the die when it changes the pad).
   * The board also has no destination discs in the single-pad case, so a stray tap
   * can never swallow the move.
   */
  const handleBoardSelectHorse = useCallback(
    (seat: SeatIndex, horseId: number) => {
      if (!onlineGame) {
        handleSelectHorse(seat, horseId);
        return;
      }
      const current = onlineGame;
      if (current.phase !== 'MOVE') return;
      if (online.mySeat === null || seat !== online.mySeat) return;
      const seatPlayer = current.players[current.currentSeat];
      if (seatPlayer.control !== 'human') return;
      const horseMoves = onlineMoves.filter(
        (move) => move.seat === seat && move.horseId === horseId
      );
      if (horseMoves.length === 0) return;
      const destinations = groupMovesByDestination(horseMoves);
      if (destinations.length === 1) {
        setSelectedHorse(null);
        setSelectedDieFilter(null);
        setAmbiguousMoves(null);
        handleExecuteMove(destinations[0][0]);
        return;
      }
      soundFx.playSelect();
      setSelectedDieFilter(null);
      setSelectedHorse((prev) =>
        prev && prev.seat === seat && prev.horseId === horseId ? null : { seat, horseId }
      );
    },
    [
      handleExecuteMove,
      handleSelectHorse,
      online.mySeat,
      onlineGame,
      onlineMoves,
      setAmbiguousMoves,
      setSelectedDieFilter,
      setSelectedHorse,
    ]
  );

  // Sync language & profile persistence
  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang];
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  // Persist sound and camera-lock settings (DIA-172).
  useEffect(() => {
    try {
      window.localStorage.setItem(SOUND_STORAGE_KEY, soundOn ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [soundOn]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CAMERA_LOCK_STORAGE_KEY, cameraLocked ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [cameraLocked]);

  useEffect(() => {
    savePlayerProfile(profile);
  }, [profile]);

  // ac-02 / req-prod-002: ensure a local UUID v4 guest id exists; never transmitted in bot/local mode.
  useEffect(() => {
    try {
      const guestId = loadOrCreateGuestId();
      if (ONLINE_ENABLED && ONLINE_API_BASE) {
        authClient.configure(ONLINE_API_BASE, guestId);
        void authClient.restore();
      }
    } catch {
      /* ignore if WebCrypto is unavailable in legacy environment */
    }
  }, []);

  // Static showcase board for home/setup screens
  const showcaseGame = useMemo(
    () =>
      createGame({
        diceMode: setup.diceMode,
        seats: ([0, 1, 2, 3] as SeatIndex[]).map((seat) => ({
          control: 'human' as const,
          character: seatCharacters[seat],
        })) as [SeatConfig, SeatConfig, SeatConfig, SeatConfig],
        matchId: 'showcase',
        seed: 'showcase',
      }),
    [seatCharacters, setup.diceMode]
  );

  const activeGame = game ?? showcaseGame;
  const sceneMode: SceneMode =
    screen === 'playing' ? 'PLAYING' : screen === 'victory' ? 'VICTORY' : 'SHOWCASE';

  const beginMatch = useCallback(
    (config: SetupConfig) => {
      const active = seatsForPlayers(config.players);
      // Ghế người chơi có thể đổi ở màn thiết lập; nếu không còn hợp lệ (đổi số người) thì về ghế đầu.
      const humanSeat = active.includes(config.humanSeat) ? config.humanSeat : active[0];
      const dict = I18N[lang];
      const seats = ([0, 1, 2, 3] as SeatIndex[]).map((seat): SeatConfig => {
        if (!active.includes(seat)) return { control: 'off' };
        const isBot = config.mode === 'bot' && seat !== humanSeat;
        const seatName = dict.seatNames[seat];
        return {
          control: isBot ? 'bot' : 'human',
          botLevel: config.botLevel,
          character: seatCharacters[seat] ?? DEFAULT_SEAT_CHARACTERS[seat],
          name: isBot ? dict.defaultPlayerBot(seatName) : dict.defaultPlayerHuman(seatName),
        };
      }) as [SeatConfig, SeatConfig, SeatConfig, SeatConfig];

      const firstSeat =
        config.firstSeat === 'random'
          ? active[Math.floor(Math.random() * active.length)]
          : config.firstSeat;

      launchGame(config.diceMode, seats, firstSeat, 'setup');
    },
    [lang, launchGame, seatCharacters]
  );

  const startMatch = useCallback(() => beginMatch(setup), [beginMatch, setup]);

  const startQuickPlay = useCallback(
    () => beginMatch({ ...setup, mode: 'bot', players: 2, firstSeat: 'random' }),
    [beginMatch, setup]
  );

  const handleStartLocalCustom = useCallback(() => {
    const activeSeats = CLOCKWISE_SEATS.filter((seat) => localPlayers[seat].control !== 'off');
    if (activeSeats.length < 2) return;
    const dict = I18N[lang];
    const seats = ([0, 1, 2, 3] as SeatIndex[]).map((seat): SeatConfig => {
      const player = localPlayers[seat];
      if (player.control === 'off') return { control: 'off' };
      const seatName = dict.seatNames[seat];
      const fallbackName =
        player.control === 'bot'
          ? dict.defaultPlayerBot(seatName)
          : dict.defaultPlayerHuman(seatName);
      return {
        control: player.control,
        botLevel: player.botDifficulty ?? 'smart',
        character: seatCharacters[seat] ?? player.character ?? DEFAULT_SEAT_CHARACTERS[seat],
        name: player.name.trim() || fallbackName,
      };
    }) as [SeatConfig, SeatConfig, SeatConfig, SeatConfig];
    launchGame(setup.diceMode, seats, undefined, 'local');
  }, [lang, launchGame, localPlayers, seatCharacters, setup.diceMode]);

  const goHome = useCallback(() => {
    resetSession();
    setPauseOpen(false);
    setLogOpen(false);
    setScreen('home');
  }, [resetSession]);

  // Keyboard shortcuts (docs/20 · a11y): R roll, 1–4 select piece, Enter confirm, Esc close overlay
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      const key = event.key.toLowerCase();

      if (key === 'escape') {
        if (accountOpen) {
          event.preventDefault();
          setAccountOpen(false);
          return;
        }
        if (rulesOpen) {
          event.preventDefault();
          setRulesOpen(false);
          return;
        }
        if (onboardingOpen && screen !== 'boot') {
          event.preventDefault();
          handleCloseOnboarding();
          return;
        }
        if (replayMatch !== null) {
          event.preventDefault();
          setReplayMatch(null);
          return;
        }
        if (mascotExportOpen) {
          event.preventDefault();
          setMascotExportOpen(false);
          return;
        }
        if (recordsTab !== null) {
          event.preventDefault();
          setRecordsTab(null);
          return;
        }
        if (ambiguousMoves) {
          event.preventDefault();
          setAmbiguousMoves(null);
          return;
        }
        if (pauseOpen) {
          event.preventDefault();
          setPauseOpen(false);
          return;
        }
        if (selectedHorse || selectedDieFilter !== null) {
          event.preventDefault();
          setSelectedHorse(null);
          setSelectedDieFilter(null);
        }
        return;
      }

      if (onboardingOpen || rulesOpen || recordsTab !== null || replayMatch !== null) return;
      if (handoffPendingSeat !== null) return;
      const kGame = onlineGame ?? game;
      const kMoves = onlineGame ? onlineMoves : moves;
      if (screen !== 'playing' || !kGame || pauseOpen) return;
      // Online commands are only actionable while the socket is connected; commands
      // issued during `reconnecting`/`disconnected` would sit queued for a resume
      // that may never come (docs/30: stale epoch is rejected server-side).
      if (onlineGame && online.status !== 'connected') return;
      // The results dialog owns the screen once the room is finished; a leftover
      // keypress would send commands the server rejects with `illegal_move`.
      if (onlineGame && onlineGame.phase === 'ENDED') return;

      if (ambiguousMoves) {
        const pick = Number(key);
        if (Number.isInteger(pick) && pick >= 1 && pick <= ambiguousMoves.length) {
          event.preventDefault();
          handleExecuteMove(ambiguousMoves[pick - 1]);
        }
        return;
      }

      if (kGame.players[kGame.currentSeat].control !== 'human') return;
      // Online shortcuts only act for our own seat; otherwise the server rejects them.
      if (onlineGame && online.mySeat !== null && kGame.currentSeat !== online.mySeat) return;

      if (key === 'r') {
        if (kGame.phase === 'ROLL') {
          event.preventDefault();
          handleRoll();
        }
        return;
      }

      const digit = Number(key);
      const isDigit = Number.isInteger(digit) && digit >= 1 && digit <= 4;

      if (key === 'enter') {
        const active = document.activeElement as HTMLElement | null;
        if (active && active.tagName === 'BUTTON') return;
        if (kGame.phase !== 'MOVE' || !selectedHorse) return;
        const options = kMoves.filter((move) => {
          if (move.seat !== selectedHorse.seat || move.horseId !== selectedHorse.horseId) return false;
          if (selectedDieFilter !== null) {
            if (move.dieIndices.length !== 1 || move.dieIndices[0] !== selectedDieFilter) return false;
          }
          return true;
        });
        if (options.length === 0) return;
        event.preventDefault();
        // Enter confirms the selected destination pads; a single destination is always
        // taken directly (the horse is only armed when it has two or more pads).
        const destinations = groupMovesByDestination(options);
        handleExecuteMove(destinations[(keyboardMoveIndex ?? 0) % destinations.length][0]);
        return;
      }

      if (!isDigit || kGame.phase !== 'MOVE') return;

      const seat = kGame.currentSeat;
      const horseId = digit - 1;
      const horseMoves = kMoves.filter((move) => move.seat === seat && move.horseId === horseId);
      if (horseMoves.length === 0) return;
      event.preventDefault();

      // One destination -> the horse goes immediately (same rule as tapping it).
      const destinations = groupMovesByDestination(horseMoves);
      if (destinations.length === 1) {
        handleExecuteMove(destinations[0][0]);
        return;
      }
      if (selectedHorse && selectedHorse.seat === seat && selectedHorse.horseId === horseId) {
        setKeyboardMoveIndex((prev) => ((prev ?? 0) + 1) % destinations.length);
        return;
      }
      setSelectedDieFilter(null);
      setSelectedHorse({ seat, horseId });
      setKeyboardMoveIndex(0);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    ambiguousMoves,
    game,
    onlineGame,
    onlineMoves,
    online.mySeat,
    online.status,
    handoffPendingSeat,
    handleExecuteMove,
    handleRoll,
    keyboardMoveIndex,
    moves,
    pauseOpen,
    recordsTab,
    replayMatch,
    mascotExportOpen,
    rulesOpen,
    accountOpen,
    onboardingOpen,
    handleCloseOnboarding,
    screen,
    selectedDieFilter,
    selectedHorse,
    setAmbiguousMoves,
    setKeyboardMoveIndex,
    setSelectedDieFilter,
    setSelectedHorse,
  ]);

  // Cross-tab profile sync
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === PROFILE_STORAGE_KEY) setProfile(loadPlayerProfile());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundOn((prev) => {
      const next = !prev;
      soundFx.setMuted(!next);
      if (next) soundFx.unlock();
      return next;
    });
  }, []);

  // Lock body scroll while modals are open on touch devices
  useEffect(() => {
    if (!rulesOpen && recordsTab === null && replayMatch === null) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [rulesOpen, recordsTab, replayMatch]);

  const handleStartVsAi = useCallback(() => {
    setSetup((prev) => ({ ...prev, mode: 'bot' }));
    setScreen('setup');
  }, []);

  const handleHomeNavigate = useCallback((target: PreGameScreen) => {
    if (target === 'MODE') {
      setScreen('mode');
      return;
    }
    if (target === 'LOCAL_SETUP') {
      setScreen('local_setup');
      return;
    }
    if (target === 'ONLINE_ENTRY') {
      setOnlineError(null);
      setScreen('online_entry');
      return;
    }
    if (target === 'HOME') setScreen('home');
  }, []);

  const handleChangeLang = useCallback((nextLang: Lang) => {
    setLang(nextLang);
    setLocalPlayers((prev) => {
      const next = { ...prev };
      const dict = I18N[nextLang];
      for (const seat of CLOCKWISE_SEATS) {
        const current = prev[seat];
        if (!isDefaultPlayerName(seat, current.name)) continue;
        const seatName = dict.seatNames[seat];
        let name: string;
        if (current.control === 'bot') {
          name = dict.defaultPlayerBot(seatName);
        } else {
          const wasYou = Object.values(I18N).some(
            (d) => current.name.trim() === d.defaultPlayerYou(d.seatNames[seat])
          );
          name = wasYou ? dict.defaultPlayerYou(seatName) : dict.defaultPlayerHuman(seatName);
        }
        next[seat] = { ...current, name };
      }
      return next;
    });
    setPlayerName((prev) => {
      const defaults = new Set(Object.values(I18N).map((item) => item.defaultOnlinePlayer));
      return defaults.has(prev) ? I18N[nextLang].defaultOnlinePlayer : prev;
    });
  }, []);

  const updateLocalPlayer = useCallback((seat: SeatIndex, patch: Partial<PlayerConfig>) => {
    setLocalPlayers((prev) => ({
      ...prev,
      [seat]: { ...prev[seat], ...patch, seat },
    }));
  }, []);

  const handleChangeTurnHandoff = useCallback((enabled: boolean) => {
    setTurnHandoffEnabled(enabled);
    try {
      window.localStorage.setItem(TURN_HANDOFF_KEY, enabled ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, []);

  const charsMountedRef = useRef(false);
  useEffect(() => {
    if (!charsMountedRef.current) {
      charsMountedRef.current = true;
      return;
    }
    writeStoredCharacters(seatCharacters);
  }, [seatCharacters]);

  const handleSeatCharacterChange = useCallback(
    (seat: SeatIndex, character: CharacterId) => {
      setSeatCharacters((prev) => ({ ...prev, [seat]: character }));
      setLocalPlayers((prev) => ({
        ...prev,
        [seat]: { ...prev[seat], character, seat },
      }));
    },
    []
  );

  const restartCurrentMatch = matchKind === 'local' ? handleStartLocalCustom : startMatch;

  const handleSaveProfile = useCallback((displayName: string, botDifficulty: BotDifficulty) => {
    setProfile((prev) => ({
      ...prev,
      displayName,
      botDifficulty,
    }));
    setSetup((prev) => ({ ...prev, botLevel: botDifficulty }));
  }, []);

  const preGameScreen: PreGameScreen | null =
    screen === 'home'
      ? 'HOME'
      : screen === 'mode'
        ? 'MODE'
        : screen === 'local_setup'
          ? 'LOCAL_SETUP'
          : screen === 'online_entry' && ONLINE_ENABLED
            ? 'ONLINE_ENTRY'
            : screen === 'lobby' && online.room
              ? 'LOBBY'
              : null;

  const noop = () => {};

  /** Remounts the scene so a recovered GPU (or a re-enabled WebGL) gets a fresh context. */
  const retryThreeScene = useCallback(() => {
    setSceneIssue(null);
    setSceneRetryKey((value) => value + 1);
  }, []);

  const activePlayGame = onlineGame ?? game;
  const isOnlineMatch = onlineGame !== null;
  const onlineCanAct =
    isOnlineMatch &&
    online.status === 'connected' &&
    online.mySeat !== null &&
    activePlayGame !== null &&
    activePlayGame.phase !== 'ENDED' &&
    activePlayGame.players[online.mySeat]?.control === 'human';
  // The room is `finished` once `matchended` lands (docs/31) and the snapshot is ENDED even
  // after a reconnect that never replayed the frame, so the phase drives the screen and the
  // server rows are used only when the client still holds them.
  const onlineMatchOver =
    isOnlineMatch && activePlayGame !== null && activePlayGame.phase === 'ENDED';
  const onlineEndRows =
    online.lastMatchEnded && onlineGame
      ? serverStandingsToRows(online.lastMatchEnded.standings, onlineGame)
      : null;
  // Camera, zoom and board export are consumed by the 3D scene only; while the 2D
  // fallback is mounted they would be dead buttons, so the HUD omits them instead.
  const sceneControls: {
    onResetCamera?: () => void;
    onToggleCameraLock?: () => void;
    onZoomIn?: () => void;
    onZoomOut?: () => void;
    onExportBoard?: () => void;
  } =
    sceneIssue === null
      ? {
          onResetCamera: () => setCameraResetSignal((value) => value + 1),
          onToggleCameraLock: () => setCameraLocked((value) => !value),
          onZoomIn: () => setZoomSignal((prev) => ({ dir: 'in', seq: (prev?.seq ?? 0) + 1 })),
          onZoomOut: () => setZoomSignal((prev) => ({ dir: 'out', seq: (prev?.seq ?? 0) + 1 })),
          onExportBoard: () => setExportImageSignal((value) => value + 1),
        }
      : {};

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#321E14]">
      {screen !== 'boot' && (
        <div className="absolute inset-0 z-0">
          {screen === 'playing' && sceneIssue !== null ? (
            <BoardFallback
              lang={lang}
              gameState={onlineGame ?? activeGame}
              legalMoves={isOnlineMatch ? onlineMoves : moves}
              canHumanAct={isOnlineMatch ? onlineCanAct : canHumanAct}
              reason={sceneIssue}
              onRoll={handleRoll}
              onExecuteMove={handleExecuteMove}
              onRetry3D={retryThreeScene}
            />
          ) : (
          <Suspense fallback={<div className="h-full w-full bg-[#321E14]" aria-hidden="true" />}>
            <LazyThreeBoardCanvas
              key={sceneRetryKey}
              lang={lang}
              sceneMode={sceneMode}
              gameState={onlineGame ?? activeGame}
              seatCharacters={seatCharacters}
              legalMoves={isOnlineMatch ? onlineMoves : moves}
              canHumanAct={isOnlineMatch ? onlineCanAct : canHumanAct}
              selectedHorse={selectedHorse}
              selectedDieFilter={selectedDieFilter}
              rollSignal={isOnlineMatch ? online.rollSignal : rollSignal}
              cameraResetSignal={cameraResetSignal}
              cameraLocked={cameraLocked}
              zoomSignal={zoomSignal}
              exportImageSignal={exportImageSignal}
              onRollDice={handleRoll}
              onSelectHorse={handleBoardSelectHorse}
              onExecuteMove={handleExecuteMove}
              onAmbiguousMove={handleAmbiguousMove}
              onUnavailable={setSceneIssue}
              qualityTier={qualityTier}
              onQualityTierChange={handleQualityTierChange}
            />
          </Suspense>
          )}
        </div>
      )}

      {screen === 'boot' && (
        <BootScreen
          lang={lang}
          onChangeLang={handleChangeLang}
          onComplete={() => setScreen('home')}
        />
      )}

      {preGameScreen !== null && (
        <ScreenOverlays
          lang={lang}
          onChangeLang={handleChangeLang}
          preGameScreen={preGameScreen}
          onNavigate={handleHomeNavigate}
          seatCharacters={seatCharacters}
          onChangeSeatCharacter={handleSeatCharacterChange}
          localPlayers={localPlayers}
          onUpdateLocalPlayer={updateLocalPlayer}
          localDiceMode={setup.diceMode}
          onChangeLocalDiceMode={(mode) => setSetup((prev) => ({ ...prev, diceMode: mode }))}
          turnHandoffEnabled={turnHandoffEnabled}
          onChangeTurnHandoffEnabled={handleChangeTurnHandoff}
          botDifficulty={setup.botLevel}
          onChangeBotDifficulty={(diff) => setSetup((prev) => ({ ...prev, botLevel: diff }))}
          playerProfile={profile}
          onStartQuickPlay={startQuickPlay}
          onStartVsAi={handleStartVsAi}
          onStartLocalCustom={handleStartLocalCustom}
          onOpenRules={() => setRulesOpen(true)}
          onOpenOnboarding={handleOpenOnboarding}
          onOpenRecords={(tab) => setRecordsTab(tab ?? 'PROFILE')}
          onOpenMascotExport={() => setMascotExportOpen(true)}
          onOpenAccount={ONLINE_ENABLED && ONLINE_API_BASE ? () => setAccountOpen(true) : undefined}
          muted={!soundOn}
          onToggleMute={toggleSound}
          qualityTier={qualityTier}
          onSelectQuality={handleSelectQuality}
          playerName={playerName}
          onChangePlayerName={setPlayerName}
          joinCodeInput={joinCodeInput}
          onChangeJoinCodeInput={setJoinCodeInput}
          room={online.room}
          myClientId={online.clientId}
          mySeat={online.mySeat}
          onlineError={onlineError}
          wsConnecting={online.connecting}
          serverWaking={false}
          connectionStatus={online.status}
          onlineEnabled={ONLINE_ENABLED}
          apiBaseUrl={ONLINE_API_BASE}
          resumableRoomCode={online.resumableRoom}
          onResumeSavedRoom={online.resumeRoom}
          onClearResumableRoom={online.clearResumableRoom}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onClaimSeat={handleClaimSeat}
          onConfigureRoomSeat={noop}
          onSetRoomSeatCharacter={handleSetRoomSeatCharacter}
          onSetRoomDiceMode={handleSetRoomDiceMode}
          onSetRoomSettings={handleSetRoomSettings}
          onSetRoomReady={handleSetReady}
          onStartOnline={handleStartOnline}
        />
      )}

      {screen === 'online_entry' && !ONLINE_ENABLED && (
        <OnlineEntryScaffold lang={lang} onBack={() => setScreen('home')} />
      )}

      {screen === 'setup' && (
        <SetupScreen
          lang={lang}
          config={setup}
          onChangeConfig={setSetup}
          seatCharacters={seatCharacters}
          onSelectCharacter={handleSeatCharacterChange}
          onStart={startMatch}
          onBack={() => setScreen('mode')}
        />
      )}

      {screen === 'playing' && activePlayGame && !onlineMatchOver && (
        <PlayingHud
          lang={lang}
          onChangeLang={handleChangeLang}
          activeGameState={activePlayGame}
          activeSeatCharacters={seatCharacters}
          logs={matchLogs}
          isOnline={isOnlineMatch}
          room={online.room}
          mySeat={online.mySeat}
          canHumanAct={isOnlineMatch ? onlineCanAct : canHumanAct}
          showTwoDice={activePlayGame.diceMode === 'two'}
          rollingAnim={false}
          selectedHorse={selectedHorse}
          selectedDieFilter={selectedDieFilter}
          onSelectDieFilter={(val) => {
            setKeyboardMoveIndex(null);
            setSelectedDieFilter(val);
          }}
          wsReconnecting={online.status === 'reconnecting'}
          connectionStatus={isOnlineMatch ? online.status : undefined}
          logOpen={logOpen}
          onToggleLog={() => setLogOpen((open) => !open)}
          chatOpen={chatOpen}
          onToggleChat={() => setChatOpen((prev) => !prev)}
          unreadChat={unreadChat}
          chatInput={onlineChatInput}
          onChangeChatInput={setOnlineChatInput}
          onSendChat={handleSendChat}
          onReportChat={isOnlineMatch ? handleReportChat : undefined}
          onTakeControl={isOnlineMatch ? handleTakeControl : undefined}
          copiedRoomLink={copiedRoomLink}
          onCopyRoomLink={handleCopyRoomLink}
          muted={!soundOn}
          onToggleMute={toggleSound}
          qualityTier={qualityTier}
          onSelectQuality={handleSelectQuality}
          {...sceneControls}
          cameraLocked={cameraLocked}
          onOpenRules={() => setRulesOpen(true)}
          onOpenOnboarding={handleOpenOnboarding}
          onOpenMascotExport={() => setMascotExportOpen(true)}
          onOpenAccount={ONLINE_ENABLED && ONLINE_API_BASE ? () => setAccountOpen(true) : undefined}
          onOpenPause={() => setPauseOpen(true)}
          onRoll={handleRoll}
        />
      )}

      {screen === 'victory' && game && (
        <VictoryModal
          lang={lang}
          onChangeLang={handleChangeLang}
          gameState={game}
          kicksBySeat={kicksBySeat}
          isOnline={false}
          muted={!soundOn}
          onToggleMute={toggleSound}
          onPlayAgain={restartCurrentMatch}
          onQuitToTitle={goHome}
          canReplay={hasReplayData(lastMatchRecord)}
          onOpenReplay={() => {
            if (lastMatchRecord) setReplayMatch(lastMatchRecord);
          }}
        />
      )}

      {screen === 'playing' && onlineMatchOver && onlineGame && (
        <VictoryModal
          lang={lang}
          onChangeLang={handleChangeLang}
          gameState={onlineGame}
          serverStandings={onlineEndRows}
          isOnline
          muted={!soundOn}
          onToggleMute={toggleSound}
          onPlayAgain={noop}
          onQuitToTitle={handleLeaveRoom}
          canReplay={onlineReplay !== null}
          replayUnavailable={onlineReplayUnavailable}
          onOpenReplay={() => {
            if (onlineReplay) setReplayMatch(onlineReplay);
          }}
        />
      )}

      {screen === 'playing' && game && handoffPendingSeat !== null && (
        <div
          role="dialog"
          aria-modal="true"
          ref={handoffRef}
          tabIndex={-1}
          className="absolute inset-0 z-40 flex items-center justify-center safe-frame bg-[#321E14]/95 p-4"
        >
          <div className="w-full max-w-sm bg-[#FAF0DC] border-2 border-[#321E14] rounded-3xl shadow-2xl p-6 text-center text-[#321E14] space-y-4">
            <div className="text-xs font-extrabold tracking-widest text-[#5B4435]">
              {t.turnHandoffKicker}
            </div>
            <div
              className="mx-auto w-20 h-20 rounded-2xl border-2 border-[#321E14] flex items-center justify-center"
              style={{ backgroundColor: SEAT_THEMES[handoffPendingSeat].light }}
            >
              <HorsePiece
                seat={handoffPendingSeat}
                horseId={0}
                character={
                  game.players[handoffPendingSeat].character ??
                  seatCharacters[handoffPendingSeat]
                }
                size={56}
                lang={lang}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-center gap-2 font-display text-2xl font-extrabold normal-case">
                <SeatShapeBadge seat={handoffPendingSeat} size={16} />
                <span>{t.turnHandoffTitle(game.players[handoffPendingSeat].name)}</span>
              </div>
              <p className="text-xs text-[#5B4435] leading-relaxed">{t.turnHandoffDesc}</p>
            </div>
            <button
              type="button"
              onClick={clearHandoff}
              className="w-full h-12 px-5 rounded-2xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] font-extrabold text-sm hover:bg-[#A93229] cursor-pointer"
            >
              {t.turnHandoffReadyBtn}
            </button>
          </div>
        </div>
      )}

      <OnboardingModal
        open={onboardingOpen && screen !== 'boot'}
        lang={lang}
        step={onboardingStep}
        onStepChange={setOnboardingStep}
        onClose={handleCloseOnboarding}
        onOpenRules={() => setRulesOpen(true)}
        onOpenAccount={ONLINE_ENABLED && ONLINE_API_BASE ? () => setAccountOpen(true) : undefined}
      />
      <RulesModal open={rulesOpen} lang={lang} onClose={() => setRulesOpen(false)} />
      <MascotExportModal
        open={mascotExportOpen}
        lang={lang}
        initialSeat={3}
        onClose={() => setMascotExportOpen(false)}
      />
      <RecordsModal
        open={recordsTab !== null}
        initialTab={recordsTab ?? 'PROFILE'}
        lang={lang}
        playerProfile={profile}
        favoriteCharacter={seatCharacters[3] ?? DEFAULT_SEAT_CHARACTERS[3]}
        onClose={() => setRecordsTab(null)}
        onSaveProfile={handleSaveProfile}
        onOpenReplay={(match) => {
          setRecordsTab(null);
          setReplayMatch(match);
        }}
        apiBaseUrl={ONLINE_ENABLED ? ONLINE_API_BASE : ''}
      />
      {ONLINE_ENABLED && ONLINE_API_BASE && (
        <AccountModal
          open={accountOpen}
          lang={lang}
          onClose={() => setAccountOpen(false)}
        />
      )}
      <ReplayModal
        open={replayMatch !== null}
        lang={lang}
        match={replayMatch}
        onClose={() => setReplayMatch(null)}
      />
      <PauseModal
        open={pauseOpen && screen === 'playing'}
        lang={lang}
        onChangeLang={handleChangeLang}
        isOnline={isOnlineMatch}
        onResume={() => setPauseOpen(false)}
        onRestart={restartCurrentMatch}
        onExportBoard={sceneControls.onExportBoard}
        onQuitToTitle={isOnlineMatch ? handleLeaveRoom : goHome}
      />

      {ambiguousMoves && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dice-picker-title"
          ref={dicePickerRef}
          tabIndex={-1}
          className="absolute inset-0 z-50 flex items-center justify-center bg-[#080E24]/55 p-4"
        >
          <div className="w-full max-w-xs animate-pop-in rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC] p-4 shadow-toy">
            <h3 id="dice-picker-title" className="font-display text-base font-black text-[#321E14]">
              {t.pickDieTitle}
            </h3>
            <div className="mt-3 flex flex-col gap-2">
              {ambiguousMoves.map((move, index) => (
                <button
                  key={`${move.horseId}-${move.dieIndices.join(',')}-${index}`}
                  type="button"
                  onClick={() => handleExecuteMove(move)}
                  className="min-h-[44px] rounded-xl border-2 border-[#321E14]/25 bg-[#FFF9ED] px-3 text-left text-xs font-extrabold text-[#321E14] transition-colors hover:border-[#321E14] hover:bg-[#FAD282] cursor-pointer"
                >
                  {t.dieAria(move.diceValues[0])} ·{' '}
                  {move.kind === 'deploy'
                    ? t.moveDeploy
                    : move.kind === 'home-enter'
                      ? t.moveHomeEnter
                      : move.kind === 'home-move'
                        ? t.moveHomeMove
                        : t.moveTrack(move.diceValues[0])}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setAmbiguousMoves(null)}
              className="mt-3 min-h-[44px] w-full rounded-xl border-2 border-[#321E14]/20 px-3 text-xs font-extrabold text-[#5B4435] cursor-pointer"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
