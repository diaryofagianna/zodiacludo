import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BootScreen } from './components/BootScreen.tsx';
import { PauseModal, VictoryModal } from './components/GameModals.tsx';
import PlayingHud from './components/PlayingHud.tsx';
import { RecordsModal, type RecordsTab } from './components/RecordsModal.tsx';
import { ReplayModal } from './components/ReplayModal.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import { MascotExportModal } from './components/MascotExportModal.tsx';
import { ScreenOverlays } from './components/ScreenOverlays.tsx';
import { OnlineEntryScaffold } from './components/screens/OnlineEntryScaffold.tsx';
import { ONLINE_ENABLED, type PreGameScreen } from './components/screens/roomCode.ts';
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
import { chooseBotChain } from './game/bot.ts';
import {
  MAX_REPLAY_EVENTS,
  PROFILE_STORAGE_KEY,
  encodeBoardSnapshot,
  loadPlayerProfile,
  recordMatch,
  savePlayerProfile,
  type MatchRecord,
  type PlayerProfile,
  type ReplayEvent,
} from './game/playerProfile.ts';
import {
  apply,
  createGame,
  legalMoves,
  type BotDifficulty,
  type DiceMode,
  type GameState,
  type MoveOption,
  type PlayerConfig,
  type SeatConfig,
} from './game/rules.ts';
import {
  I18N,
  createLocalizedPlayers,
  isDefaultPlayerName,
  normalizeLang,
  type GameLogEntry,
  type Lang,
} from './i18n.ts';
import type { SceneMode } from './scene/ThreeBoardCanvas.tsx';
import { soundFx } from './utils/sound.ts';

const LazyThreeBoardCanvas = lazy(() => import('./scene/ThreeBoardCanvas.tsx'));

type Screen =
  | 'boot'
  | 'home'
  | 'mode'
  | 'local_setup'
  | 'online_entry'
  | 'setup'
  | 'playing'
  | 'victory';

const LANG_STORAGE_KEY = 'zodiacludo.lang';
const TURN_HANDOFF_KEY = 'zodiacludo.turnHandoff';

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

function createLocalMatchIdentity(): { matchId: string; seed: string } {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    const now = Date.now();
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = (now + i * 31) & 0xff;
    }
  }
  const seed = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return {
    matchId: `local-${seed.slice(0, 12)}`,
    seed,
  };
}

function playMoveFeedback(move: MoveOption): void {
  if (move.kicks.length > 0) {
    soundFx.playKick();
  } else if (move.finishes) {
    soundFx.playFinishSlot();
  } else if (move.kind === 'deploy') {
    soundFx.playDeploy();
  } else {
    soundFx.playHop();
  }
}

export const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>('boot');
  const [lang, setLang] = useState<Lang>(readInitialLang);
  const [soundOn, setSoundOn] = useState<boolean>(() => !soundFx.muted);
  const [setup, setSetup] = useState<SetupConfig>(DEFAULT_SETUP);
  const [seatCharacters, setSeatCharacters] = useState<Record<SeatIndex, CharacterId>>(
    readStoredCharacters
  );
  const [localPlayers, setLocalPlayers] = useState<Record<SeatIndex, PlayerConfig>>(() =>
    createLocalizedPlayers(readInitialLang(), readStoredCharacters())
  );
  const [turnHandoffEnabled, setTurnHandoffEnabled] = useState<boolean>(readInitialTurnHandoff);
  const [handoffPendingSeat, setHandoffPendingSeat] = useState<SeatIndex | null>(null);
  const [matchKind, setMatchKind] = useState<'setup' | 'local'>('setup');
  // Trạng thái màn OnlineEntry (chỉ dùng khi ONLINE_ENABLED = true; hiện chưa có lớp mạng)
  const [playerName, setPlayerName] = useState<string>(
    () => I18N[readInitialLang()].defaultOnlinePlayer
  );
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [onlineError, setOnlineError] = useState<string | null>(null);

  const [game, setGame] = useState<GameState | null>(null);
  const [selectedHorse, setSelectedHorse] = useState<{ seat: SeatIndex; horseId: number } | null>(null);
  const [selectedDieFilter, setSelectedDieFilter] = useState<number | null>(null);
  const [keyboardMoveIndex, setKeyboardMoveIndex] = useState<number | null>(null);
  const [ambiguousMoves, setAmbiguousMoves] = useState<MoveOption[] | null>(null);
  const [rollSignal, setRollSignal] = useState(0);
  const [cameraResetSignal, setCameraResetSignal] = useState(0);
  const [exportImageSignal, setExportImageSignal] = useState(0);
  const [zoomSignal, setZoomSignal] = useState<{ dir: 'in' | 'out'; seq: number } | null>(null);
  const [cameraLocked, setCameraLocked] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [matchLogs, setMatchLogs] = useState<GameLogEntry[]>([]);
  const [profile, setProfile] = useState<PlayerProfile>(loadPlayerProfile);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [mascotExportOpen, setMascotExportOpen] = useState(false);
  const [recordsTab, setRecordsTab] = useState<RecordsTab | null>(null);
  const [replayMatch, setReplayMatch] = useState<MatchRecord | null>(null);
  const [lastMatchRecord, setLastMatchRecord] = useState<MatchRecord | null>(null);
  const [kicksBySeat, setKicksBySeat] = useState<Partial<Record<SeatIndex, number>>>({});
  // Số lần người chơi bắt quân trong ván hiện tại + chống ghi trùng một ván vào hồ sơ.
  const matchKicksRef = useRef(0);
  const kicksBySeatRef = useRef<Partial<Record<SeatIndex, number>>>({});
  const replayEventsRef = useRef<ReplayEvent[]>([]);
  const logSeqRef = useRef(0);
  const recordedMatchRef = useRef<string | null>(null);
  // Màn chuyển lượt (pass-and-play): ghế + khoá lượt của lần trước để phát hiện đổi người.
  const lastHandoffSeatRef = useRef<SeatIndex | null>(null);
  const lastHandoffTurnKeyRef = useRef<string>('');
  const botChainQueueRef = useRef<MoveOption[]>([]);
  const t = I18N[lang];

  // Đồng bộ ngôn ngữ / âm thanh ra ngoài
  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  useEffect(() => {
    savePlayerProfile(profile);
  }, [profile]);

  // State tĩnh cho cảnh SHOWCASE (màn hình chính / thiết lập): cả 4 ghế hiện quân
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

  const moves = useMemo(() => (game ? legalMoves(game) : []), [game]);

  const currentPlayer = game ? game.players[game.currentSeat] : null;
  const canHumanAct =
    game !== null &&
    screen === 'playing' &&
    game.phase !== 'ENDED' &&
    currentPlayer !== null &&
    currentPlayer.control === 'human';

  const launchGame = useCallback(
    (
      diceMode: DiceMode,
      seats: [SeatConfig, SeatConfig, SeatConfig, SeatConfig],
      firstSeat: SeatIndex | undefined,
      kind: 'setup' | 'local'
    ) => {
      matchKicksRef.current = 0;
      kicksBySeatRef.current = {};
      setKicksBySeat({});
      recordedMatchRef.current = null;
      setLastMatchRecord(null);
      setReplayMatch(null);
      setMatchLogs([]);
      logSeqRef.current = 0;
      soundFx.unlock();
      setMatchKind(kind);
      const { matchId, seed } = createLocalMatchIdentity();
      const initial = createGame({ diceMode, seats, firstSeat, matchId, seed });
      replayEventsRef.current = [
        {
          seat: initial.currentSeat,
          kind: 'start',
          board: encodeBoardSnapshot(initial),
        },
      ];
      setGame(initial);
      setSelectedHorse(null);
      setSelectedDieFilter(null);
      setAmbiguousMoves(null);
      setRollSignal(0);
      setCameraLocked(false);
      setPauseOpen(false);
      setLogOpen(false);
      setHandoffPendingSeat(null);
      lastHandoffSeatRef.current = null;
      lastHandoffTurnKeyRef.current = '';
      botChainQueueRef.current = [];
      setScreen('playing');
    },
    []
  );

  const beginMatch = useCallback(
    (config: SetupConfig) => {
      const active = seatsForPlayers(config.players);
      const dict = I18N[lang];
      const seats = ([0, 1, 2, 3] as SeatIndex[]).map((seat): SeatConfig => {
        if (!active.includes(seat)) return { control: 'off' };
        const isBot = config.mode === 'bot' && seat !== 0;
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

  // Bắt đầu theo cấu hình hiện tại trong SetupScreen
  const startMatch = useCallback(() => beginMatch(setup), [beginMatch, setup]);

  // Chơi nhanh từ ModeScreen: 1 người + 1 bot, dùng luật xúc xắc / độ khó đang chọn
  const startQuickPlay = useCallback(
    () => beginMatch({ ...setup, mode: 'bot', players: 2, firstSeat: 'random' }),
    [beginMatch, setup]
  );

  // Vào bàn 3D từ LocalSetupScreen: dùng đúng tên, người/bot/tắt và linh vật từng ghế
  const handleStartLocalCustom = useCallback(() => {
    const activeSeats = CLOCKWISE_SEATS.filter(
      (seat) => localPlayers[seat].control !== 'off'
    );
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
    // firstSeat = undefined → engine chọn ghế bật đầu tiên theo chiều kim đồng hồ (như cocangua)
    launchGame(setup.diceMode, seats, undefined, 'local');
  }, [lang, launchGame, localPlayers, seatCharacters, setup.diceMode]);

  const pushLog = useCallback((entry: Omit<GameLogEntry, 'id'>) => {
    logSeqRef.current += 1;
    const id = `log-${logSeqRef.current}`;
    setMatchLogs((prev) => [{ ...entry, id }, ...prev].slice(0, 30));
  }, []);

  const pushReplayEvent = useCallback((event: ReplayEvent) => {
    if (replayEventsRef.current.length < MAX_REPLAY_EVENTS) {
      replayEventsRef.current.push(event);
    }
  }, []);

  const goHome = useCallback(() => {
    setGame(null);
    setSelectedHorse(null);
    setSelectedDieFilter(null);
    setAmbiguousMoves(null);
    setPauseOpen(false);
    setLogOpen(false);
    setHandoffPendingSeat(null);
    lastHandoffSeatRef.current = null;
    lastHandoffTurnKeyRef.current = '';
    botChainQueueRef.current = [];
    setScreen('home');
  }, []);

  const handleRoll = useCallback(() => {
    if (!game || game.phase !== 'ROLL') return;
    if (game.players[game.currentSeat].control !== 'human') return;
    const actingSeat = game.currentSeat;
    soundFx.unlock();
    soundFx.playDiceRoll();
    const { state: next } = apply(game, { type: 'roll' });
    const skipped = next.phase === 'ROLL' && next.currentSeat !== actingSeat;
    if (skipped) soundFx.playNoMoves();
    pushLog({
      seat: actingSeat,
      kind: skipped ? 'skip' : 'roll',
      dice: next.lastDice,
    });
    pushReplayEvent({
      seat: actingSeat,
      kind: skipped ? 'skip' : 'roll',
      dice: next.lastDice,
      board: encodeBoardSnapshot(next),
    });
    setGame(next);
    setRollSignal((value) => value + 1);
    setSelectedHorse(null);
    setSelectedDieFilter(null);
  }, [game, pushLog, pushReplayEvent]);

  const handleSelectHorse = useCallback(
    (seat: SeatIndex, horseId: number) => {
      if (!game || game.phase !== 'MOVE') return;
      if (game.players[game.currentSeat].control !== 'human') return;
      if (seat !== game.currentSeat) return;
      soundFx.playSelect();
      setSelectedDieFilter(null);
      setSelectedHorse((prev) =>
        prev && prev.seat === seat && prev.horseId === horseId ? null : { seat, horseId }
      );
    },
    [game]
  );

  const handleExecuteMove = useCallback(
    (move: MoveOption) => {
      if (!game || game.phase !== 'MOVE') return;
      if (game.players[game.currentSeat].control !== 'human') return;
      let next: GameState;
      try {
        next = apply(game, { type: 'move', move }).state;
      } catch (error) {
        console.warn('[engine] nước đi bị từ chối', error);
        return;
      }
      playMoveFeedback(move);
      if (move.kicks.length > 0) {
        matchKicksRef.current += move.kicks.length;
        kicksBySeatRef.current = {
          ...kicksBySeatRef.current,
          [move.seat]: (kicksBySeatRef.current[move.seat] ?? 0) + move.kicks.length,
        };
        setKicksBySeat(kicksBySeatRef.current);
      }
      const evKind =
        next.phase === 'ENDED'
          ? 'win'
          : move.kicks.length > 0
            ? 'kick'
            : move.finishes
              ? 'finish'
              : move.kind === 'deploy'
                ? 'deploy'
                : 'move';
      pushLog({
        seat: move.seat,
        kind: evKind,
        steps: move.diceValues.reduce((sum, v) => sum + v, 0),
        kicks: move.kicks.length,
      });
      pushReplayEvent({
        seat: move.seat,
        kind: evKind === 'deploy' ? 'move' : evKind,
        board: encodeBoardSnapshot(next),
      });
      setGame(next);
      setSelectedHorse(null);
      setSelectedDieFilter(null);
      setAmbiguousMoves(null);
    },
    [game, pushLog, pushReplayEvent]
  );

  const handleAmbiguousMove = useCallback(
    (options: MoveOption[]) => {
      if (options.length === 0) return;
      // Bộ đôi cùng giá trị: mọi phương án tương đương nhau, chọn phương án đầu.
      const allSameDieValue = options.every(
        (move) => move.diceValues.join(',') === options[0].diceValues.join(',')
      );
      if (allSameDieValue) {
        handleExecuteMove(options[0]);
        return;
      }
      setAmbiguousMoves(options);
    },
    [handleExecuteMove]
  );

  // Đổi lựa chọn quân thì đưa con trỏ bàn phím về chip đầu tiên
  useEffect(() => {
    setKeyboardMoveIndex(null);
  }, [selectedHorse]);

  // Phím tắt (docs/20 · a11y): R tung, 1–4 chọn quân, Enter xác nhận, Esc đóng hộp thoại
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

      // Esc: đóng lớp phủ trên cùng, rồi bỏ chọn
      if (key === 'escape') {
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
        if (rulesOpen) {
          event.preventDefault();
          setRulesOpen(false);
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

      if (rulesOpen || recordsTab !== null || replayMatch !== null) return;
      if (handoffPendingSeat !== null) return;

      if (screen !== 'playing' || !game) return;
      if (pauseOpen) return;

      // Hộp chọn viên xúc xắc: số thứ tự chọn thẳng phương án
      if (ambiguousMoves) {
        const pick = Number(key);
        if (Number.isInteger(pick) && pick >= 1 && pick <= ambiguousMoves.length) {
          event.preventDefault();
          handleExecuteMove(ambiguousMoves[pick - 1]);
        }
        return;
      }

      if (game.players[game.currentSeat].control !== 'human') return;

      if (key === 'r') {
        if (game.phase === 'ROLL') {
          event.preventDefault();
          handleRoll();
        }
        return;
      }

      const digit = Number(key);
      const isDigit = Number.isInteger(digit) && digit >= 1 && digit <= 4;

      if (key === 'enter') {
        // Nút đang focus tự xử lý Enter, tránh kích hoạt hai lần
        const active = document.activeElement as HTMLElement | null;
        if (active && active.tagName === 'BUTTON') return;
        if (game.phase !== 'MOVE' || !selectedHorse) return;
        const options = moves.filter((move) => {
          if (move.seat !== selectedHorse.seat || move.horseId !== selectedHorse.horseId) return false;
          if (selectedDieFilter !== null) {
            if (move.dieIndices.length !== 1 || move.dieIndices[0] !== selectedDieFilter) return false;
          }
          return true;
        });
        if (options.length === 0) return;
        event.preventDefault();
        handleExecuteMove(options[(keyboardMoveIndex ?? 0) % options.length]);
        return;
      }

      if (!isDigit || game.phase !== 'MOVE') return;

      const seat = game.currentSeat;
      const horseId = digit - 1;
      const horseMoves = moves.filter((move) => move.seat === seat && move.horseId === horseId);
      if (horseMoves.length === 0) return;
      event.preventDefault();

      // Một nước duy nhất: đi luôn. Nhiều nước: chọn quân rồi lặp phím để chọn phương án.
      if (horseMoves.length === 1) {
        handleExecuteMove(horseMoves[0]);
        return;
      }
      if (selectedHorse && selectedHorse.seat === seat && selectedHorse.horseId === horseId) {
        setKeyboardMoveIndex((prev) => ((prev ?? 0) + 1) % horseMoves.length);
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
    screen,
    selectedDieFilter,
    selectedHorse,
  ]);

  // Lượt bot: tự tung rồi tự đi theo mức đã chọn, trễ 600–900 ms (docs/12)
  useEffect(() => {
    if (screen !== 'playing' || pauseOpen || !game || game.phase === 'ENDED') return;
    const player = game.players[game.currentSeat];
    if (player.control !== 'bot') return;

    const delay = 620 + Math.random() * 260;
    const timer = window.setTimeout(() => {
      if (game.phase === 'ROLL') {
        const actingSeat = game.currentSeat;
        soundFx.playDiceRoll();
        const { state: next } = apply(game, { type: 'roll' });
        const skipped = next.phase === 'ROLL' && next.currentSeat !== actingSeat;
        if (skipped) soundFx.playNoMoves();
        pushLog({
          seat: actingSeat,
          kind: skipped ? 'skip' : 'roll',
          dice: next.lastDice,
        });
        pushReplayEvent({
          seat: actingSeat,
          kind: skipped ? 'skip' : 'roll',
          dice: next.lastDice,
          board: encodeBoardSnapshot(next),
        });
        setGame(next);
        setRollSignal((value) => value + 1);
        return;
      }
      if (game.phase === 'MOVE') {
        let move: MoveOption | null = null;
        if (botChainQueueRef.current.length > 0 && game.roll?.mode === 'split') {
          const [queued, ...rest] = botChainQueueRef.current;
          botChainQueueRef.current = rest;
          move = queued;
        } else {
          const chain = chooseBotChain(game, player.botLevel);
          if (!chain || chain.length === 0) return;
          move = chain[0];
          botChainQueueRef.current = chain.slice(1);
        }
        try {
          const { state: next } = apply(game, { type: 'move', move });
          if (next.phase !== 'MOVE' || next.currentSeat !== move.seat) {
            botChainQueueRef.current = [];
          }
          playMoveFeedback(move);
          if (move.kicks.length > 0) {
            kicksBySeatRef.current = {
              ...kicksBySeatRef.current,
              [move.seat]: (kicksBySeatRef.current[move.seat] ?? 0) + move.kicks.length,
            };
            setKicksBySeat(kicksBySeatRef.current);
          }
          const evKind =
            next.phase === 'ENDED'
              ? 'win'
              : move.kicks.length > 0
                ? 'kick'
                : move.finishes
                  ? 'finish'
                  : move.kind === 'deploy'
                    ? 'deploy'
                    : 'move';
          pushLog({
            seat: move.seat,
            kind: evKind,
            steps: move.diceValues.reduce((sum, v) => sum + v, 0),
            kicks: move.kicks.length,
          });
          pushReplayEvent({
            seat: move.seat,
            kind: evKind === 'deploy' ? 'move' : evKind,
            board: encodeBoardSnapshot(next),
          });
          setGame(next);
        } catch (error) {
          botChainQueueRef.current = [];
          console.warn('[bot] nước đi không hợp lệ', error);
        }
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [screen, pauseOpen, game, pushLog, pushReplayEvent]);

  // Màn chuyển lượt (pass-and-play): hiện khi đổi sang người chơi người thật khác trong ván tại chỗ
  useEffect(() => {
    if (screen !== 'playing' || matchKind !== 'local' || !turnHandoffEnabled) {
      setHandoffPendingSeat(null);
      return;
    }
    if (!game || game.phase !== 'ROLL') return;
    const humanSeatsCount = CLOCKWISE_SEATS.filter(
      (seat) => game.players[seat].control === 'human'
    ).length;
    if (humanSeatsCount < 2) return;
    const activePlayer = game.players[game.currentSeat];
    if (activePlayer.control !== 'human') return;

    const turnKey = `${game.turnCount}-${game.currentSeat}-${game.bonusRollsUsed}`;
    if (
      lastHandoffSeatRef.current !== null &&
      lastHandoffSeatRef.current !== game.currentSeat &&
      lastHandoffTurnKeyRef.current !== turnKey
    ) {
      setHandoffPendingSeat(game.currentSeat);
    }
    lastHandoffSeatRef.current = game.currentSeat;
    lastHandoffTurnKeyRef.current = turnKey;
  }, [game, matchKind, screen, turnHandoffEnabled]);

  // Ghi ván vừa kết thúc vào hồ sơ — mỗi matchId chỉ ghi đúng một lần
  useEffect(() => {
    if (screen !== 'playing' || !game || game.phase !== 'ENDED') return;
    if (recordedMatchRef.current === game.matchId) return;
    recordedMatchRef.current = game.matchId;
    const winnerSeat = game.winner;
    const winnerPlayer = winnerSeat !== null ? game.players[winnerSeat] : null;
    // Suy ra chế độ / số người từ chính ván đấu để "Chơi nhanh" cũng ghi đúng.
    const activeSeats = ([0, 1, 2, 3] as SeatIndex[]).filter(
      (seat) => game.players[seat].control !== 'off'
    );
    const matchMode: 'bot' | 'local' = activeSeats.some(
      (seat) => game.players[seat].control === 'bot'
    )
      ? 'bot'
      : 'local';
    const matchPlayers = (activeSeats.length === 3 ? 3 : activeSeats.length === 4 ? 4 : 2) as
      | 2
      | 3
      | 4;
    const record: MatchRecord = {
      id: game.matchId,
      finishedAt: Date.now(),
      mode: matchMode,
      players: matchPlayers,
      diceMode: game.diceMode,
      winnerSeat,
      winnerCharacter: winnerPlayer?.character ?? null,
      winnerName: winnerPlayer?.name,
      participantNames: activeSeats.map((seat) => game.players[seat].name),
      humanWon: matchMode === 'bot' && winnerPlayer !== null && winnerPlayer.control === 'human',
      turns: game.turnCount,
      kicks: matchMode === 'bot' ? matchKicksRef.current : 0,
      reason: game.endReason,
      replay: replayEventsRef.current.length > 0 ? [...replayEventsRef.current] : undefined,
    };
    setLastMatchRecord(record);
    setProfile((prev) => recordMatch(prev, record));
  }, [game, screen]);

  // Kết thúc ván: chờ animation nước đi cuối rồi chuyển sang cảnh Victory
  useEffect(() => {
    if (screen !== 'playing' || !game || game.phase !== 'ENDED') return;
    const timer = window.setTimeout(() => {
      setScreen('victory');
      soundFx.playVictory();
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [screen, game]);

  // Đồng bộ hồ sơ khi tab khác ghi vào cùng localStorage (2 tab cùng mở game)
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

  // Khoá cuộn trang khi đang mở hộp thoại (luật chơi / thành tích / xem lại) trên thiết bị cảm ứng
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

  const handleModeNavigate = useCallback((target: PreGameScreen) => {
    if (target === 'ONLINE_ENTRY') {
      setOnlineError(null);
      setScreen('online_entry');
      return;
    }
    if (target === 'LOCAL_SETUP') {
      setScreen('local_setup');
    }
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
    // Đổi tên mặc định của các ghế đang dùng tên theo ngôn ngữ; tên người chơi tự đặt giữ nguyên.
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

  // Chưa có lớp mạng online (ONLINE_ENABLED = false): báo lỗi kết nối thay vì tạo phòng giả.
  const notifyOnlineUnavailable = useCallback(() => {
    setOnlineError(I18N[lang].wsConnectError);
  }, [lang]);

  // Chơi lại: ván tại chỗ dựng lại từ LocalSetupScreen, còn ván với AI dùng SetupScreen.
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
            : null;

  const noop = () => {};

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#321E14]">
      {screen !== 'boot' && (
        <div className="absolute inset-0 z-0">
          <Suspense fallback={<div className="h-full w-full bg-[#321E14]" aria-hidden="true" />}>
            <LazyThreeBoardCanvas
              lang={lang}
              sceneMode={sceneMode}
              gameState={activeGame}
              seatCharacters={seatCharacters}
              legalMoves={moves}
              canHumanAct={canHumanAct}
              selectedHorse={selectedHorse}
              selectedDieFilter={selectedDieFilter}
              rollSignal={rollSignal}
              cameraResetSignal={cameraResetSignal}
              cameraLocked={cameraLocked}
              zoomSignal={zoomSignal}
              exportImageSignal={exportImageSignal}
              onRollDice={handleRoll}
              onSelectHorse={handleSelectHorse}
              onExecuteMove={handleExecuteMove}
              onAmbiguousMove={handleAmbiguousMove}
            />
          </Suspense>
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
          onOpenRecords={(tab) => setRecordsTab(tab ?? 'PROFILE')}
          onOpenMascotExport={() => setMascotExportOpen(true)}
          muted={!soundOn}
          onToggleMute={toggleSound}
          playerName={playerName}
          onChangePlayerName={setPlayerName}
          joinCodeInput={joinCodeInput}
          onChangeJoinCodeInput={setJoinCodeInput}
          room={null}
          myClientId=""
          mySeat={null}
          onlineError={onlineError}
          wsConnecting={false}
          serverWaking={false}
          onlineEnabled={ONLINE_ENABLED}
          onCreateRoom={notifyOnlineUnavailable}
          onJoinRoom={notifyOnlineUnavailable}
          onLeaveRoom={noop}
          onClaimSeat={noop}
          onConfigureRoomSeat={noop}
          onSetRoomSeatCharacter={noop}
          onSetRoomDiceMode={noop}
          onStartOnline={noop}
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

      {screen === 'playing' && game && (
        <PlayingHud
          lang={lang}
          onChangeLang={handleChangeLang}
          activeGameState={game}
          activeSeatCharacters={seatCharacters}
          logs={matchLogs}
          isOnline={false}
          room={null}
          mySeat={null}
          canHumanAct={canHumanAct}
          showTwoDice={game.diceMode === 'two'}
          rollingAnim={false}
          selectedHorse={selectedHorse}
          selectedDieFilter={selectedDieFilter}
          onSelectDieFilter={(val) => {
            setKeyboardMoveIndex(null);
            setSelectedDieFilter(val);
          }}
          wsReconnecting={false}
          logOpen={logOpen}
          onToggleLog={() => setLogOpen((open) => !open)}
          chatOpen={false}
          onToggleChat={noop}
          unreadChat={0}
          chatInput=""
          onChangeChatInput={noop}
          onSendChat={noop}
          copiedRoomLink={false}
          onCopyRoomLink={noop}
          muted={!soundOn}
          onToggleMute={toggleSound}
          onResetCamera={() => setCameraResetSignal((value) => value + 1)}
          cameraLocked={cameraLocked}
          onToggleCameraLock={() => setCameraLocked((value) => !value)}
          onZoomIn={() =>
            setZoomSignal((prev) => ({ dir: 'in', seq: (prev?.seq ?? 0) + 1 }))
          }
          onZoomOut={() =>
            setZoomSignal((prev) => ({ dir: 'out', seq: (prev?.seq ?? 0) + 1 }))
          }
          onExportBoard={() => setExportImageSignal((value) => value + 1)}
          onOpenRules={() => setRulesOpen(true)}
          onOpenMascotExport={() => setMascotExportOpen(true)}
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
          isHost
          muted={!soundOn}
          onToggleMute={toggleSound}
          onPlayAgain={restartCurrentMatch}
          onQuitToTitle={goHome}
          canReplay={Boolean(lastMatchRecord?.replay && lastMatchRecord.replay.length > 0)}
          onOpenReplay={() => {
            if (lastMatchRecord) setReplayMatch(lastMatchRecord);
          }}
        />
      )}

      {/* Màn chuyển lượt khi chơi chung một thiết bị (LocalSetupScreen bật "Màn hình chuyển lượt") */}
      {screen === 'playing' && game && handoffPendingSeat !== null && (
        <div
          role="dialog"
          aria-modal="true"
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
              <div className="flex items-center justify-center gap-2 font-display text-2xl font-extrabold">
                <SeatShapeBadge seat={handoffPendingSeat} size={16} />
                <span>{t.turnHandoffTitle(game.players[handoffPendingSeat].name)}</span>
              </div>
              <p className="text-xs text-[#5B4435] leading-relaxed">{t.turnHandoffDesc}</p>
            </div>
            <button
              type="button"
              onClick={() => setHandoffPendingSeat(null)}
              className="w-full h-12 px-5 rounded-2xl bg-[#F15F57] border border-[#321E14] text-[#FAF0DC] font-extrabold text-sm hover:bg-[#DF4E46] cursor-pointer"
            >
              {t.turnHandoffReadyBtn}
            </button>
          </div>
        </div>
      )}

      {/* Bảng luật chơi + bảng thành tích + xem lại + tạm dừng */}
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
      />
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
        isOnline={false}
        isHost
        onResume={() => setPauseOpen(false)}
        onRestart={restartCurrentMatch}
        onExportBoard={() => setExportImageSignal((value) => value + 1)}
        onQuitToTitle={goHome}
      />

      {/* Hộp chọn viên xúc xắc khi một cú chạm ứng với nhiều nước khác nhau */}
      {ambiguousMoves && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#080E24]/55 p-4">
          <div className="w-full max-w-xs animate-pop-in rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC] p-4 shadow-toy">
            <h3 className="font-display text-base font-black text-[#321E14]">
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
