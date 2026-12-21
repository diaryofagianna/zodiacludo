import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BootScreen } from './components/BootScreen.tsx';
import { GameHud } from './components/GameHud.tsx';
import { RecordsModal, type RecordsTab } from './components/RecordsModal.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import { HomeScreen } from './components/screens/HomeScreen.tsx';
import { LocalSetupScreen } from './components/screens/LocalSetupScreen.tsx';
import { ModeScreen } from './components/screens/ModeScreen.tsx';
import { OnlineEntryScaffold } from './components/screens/OnlineEntryScaffold.tsx';
import { OnlineEntryScreen } from './components/screens/OnlineEntryScreen.tsx';
import { PreGameShell } from './components/screens/PreGameShell.tsx';
import { ONLINE_ENABLED, type PreGameScreen } from './components/screens/roomCode.ts';
import { SetupScreen, DEFAULT_SETUP, seatsForPlayers, type SetupConfig } from './components/SetupScreen.tsx';
import { HorsePiece } from './components/HorsePiece.tsx';
import { SeatShapeBadge } from './components/SeatShapeBadge.tsx';
import { VictoryOverlay } from './components/VictoryOverlay.tsx';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from './game/characters.ts';
import { CLOCKWISE_SEATS, SEAT_THEMES, type SeatIndex } from './game/boardGeometry.ts';
import { chooseBotMove } from './game/bot.ts';
import {
  PROFILE_STORAGE_KEY,
  loadPlayerProfile,
  recordMatch,
  savePlayerProfile,
  type PlayerProfile,
} from './game/playerProfile.ts';
import {
  applyMove,
  createGame,
  legalMoves,
  rollDice,
  type DiceMode,
  type GameState,
  type MoveOption,
  type PlayerConfig,
  type SeatConfig,
} from './game/rules.ts';
import { I18N, createLocalizedPlayers, isDefaultPlayerName, normalizeLang, type Lang } from './i18n.ts';
import { ThreeBoardCanvas, type SceneMode } from './scene/ThreeBoardCanvas.tsx';
import { soundFx } from './utils/sound.ts';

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
const SOUND_STORAGE_KEY = 'zodiacludo.sound';
const TURN_HANDOFF_KEY = 'zodiacludo.turnHandoff';

function readInitialLang(): Lang {
  try {
    return normalizeLang(window.localStorage.getItem(LANG_STORAGE_KEY));
  } catch {
    return 'vn';
  }
}

function readInitialSound(): boolean {
  try {
    return window.localStorage.getItem(SOUND_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

function readInitialTurnHandoff(): boolean {
  try {
    return window.localStorage.getItem(TURN_HANDOFF_KEY) === '1';
  } catch {
    return false;
  }
}

function playMoveFeedback(move: MoveOption): void {
  if (move.kicks.length > 0) {
    soundFx.playCapture();
  } else if (move.finishes) {
    soundFx.playFinish();
  } else if (move.kind === 'deploy') {
    soundFx.playDeploy();
  } else {
    soundFx.playMove();
  }
}

export const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>('boot');
  const [lang, setLang] = useState<Lang>(readInitialLang);
  const [soundOn, setSoundOn] = useState<boolean>(readInitialSound);
  const [setup, setSetup] = useState<SetupConfig>(DEFAULT_SETUP);
  const [seatCharacters, setSeatCharacters] = useState<Record<SeatIndex, CharacterId>>({
    ...DEFAULT_SEAT_CHARACTERS,
  });
  const [localPlayers, setLocalPlayers] = useState<Record<SeatIndex, PlayerConfig>>(() =>
    createLocalizedPlayers(readInitialLang(), { ...DEFAULT_SEAT_CHARACTERS })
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
  const [zoomSignal, setZoomSignal] = useState<{ dir: 'in' | 'out'; seq: number } | null>(null);
  const [cameraLocked, setCameraLocked] = useState(false);
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [profile, setProfile] = useState<PlayerProfile>(loadPlayerProfile);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [recordsTab, setRecordsTab] = useState<RecordsTab | null>(null);
  // Số lần người chơi bắt quân trong ván hiện tại + chống ghi trùng một ván vào hồ sơ.
  const matchKicksRef = useRef(0);
  const recordedMatchRef = useRef<string | null>(null);
  // Màn chuyển lượt (pass-and-play): ghế + khoá lượt của lần trước để phát hiện đổi người.
  const lastHandoffSeatRef = useRef<SeatIndex | null>(null);
  const lastHandoffTurnKeyRef = useRef<string>('');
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
    soundFx.setMuted(!soundOn);
    try {
      window.localStorage.setItem(SOUND_STORAGE_KEY, soundOn ? 'on' : 'off');
    } catch {
      /* ignore */
    }
  }, [soundOn]);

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
      recordedMatchRef.current = null;
      soundFx.unlock();
      setMatchKind(kind);
      setGame(createGame({ diceMode, seats, firstSeat }));
      setSelectedHorse(null);
      setSelectedDieFilter(null);
      setAmbiguousMoves(null);
      setRollSignal(0);
      setCameraLocked(false);
      setHandoffPendingSeat(null);
      lastHandoffSeatRef.current = null;
      lastHandoffTurnKeyRef.current = '';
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

  const goHome = useCallback(() => {
    setGame(null);
    setSelectedHorse(null);
    setSelectedDieFilter(null);
    setAmbiguousMoves(null);
    setLeaveConfirm(false);
    setHandoffPendingSeat(null);
    lastHandoffSeatRef.current = null;
    lastHandoffTurnKeyRef.current = '';
    setScreen('home');
  }, []);

  const handleRoll = useCallback(() => {
    if (!game || game.phase !== 'ROLL') return;
    if (game.players[game.currentSeat].control !== 'human') return;
    soundFx.unlock();
    soundFx.playClick();
    setGame(rollDice(game));
    setRollSignal((value) => value + 1);
    setSelectedHorse(null);
    setSelectedDieFilter(null);
  }, [game]);

  const handleSelectHorse = useCallback(
    (seat: SeatIndex, horseId: number) => {
      if (!game || game.phase !== 'MOVE') return;
      if (game.players[game.currentSeat].control !== 'human') return;
      if (seat !== game.currentSeat) return;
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
        next = applyMove(game, move);
      } catch (error) {
        console.warn('[engine] nước đi bị từ chối', error);
        return;
      }
      playMoveFeedback(move);
      if (move.kicks.length > 0) matchKicksRef.current += move.kicks.length;
      setGame(next);
      setSelectedHorse(null);
      setSelectedDieFilter(null);
      setAmbiguousMoves(null);
    },
    [game]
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
        if (leaveConfirm) {
          event.preventDefault();
          setLeaveConfirm(false);
          return;
        }
        if (selectedHorse || selectedDieFilter !== null) {
          event.preventDefault();
          setSelectedHorse(null);
          setSelectedDieFilter(null);
        }
        return;
      }

      // Hộp thoại luật/thành tích đang mở: chặn phím tắt ván đấu (R, 1–4, Enter) phía sau lớp phủ
      if (rulesOpen || recordsTab !== null) return;
      // Màn chuyển lượt đang che bàn cờ: không nhận phím tắt ván đấu
      if (handoffPendingSeat !== null) return;

      if (screen !== 'playing' || !game) return;
      if (leaveConfirm) return;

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
    leaveConfirm,
    moves,
    recordsTab,
    rulesOpen,
    screen,
    selectedDieFilter,
    selectedHorse,
  ]);

  // Lượt bot: tự tung rồi tự đi theo mức đã chọn, trễ 600–900 ms (docs/12)
  useEffect(() => {
    if (screen !== 'playing' || !game || game.phase === 'ENDED') return;
    const player = game.players[game.currentSeat];
    if (player.control !== 'bot') return;

    const delay = 620 + Math.random() * 260;
    const timer = window.setTimeout(() => {
      if (game.phase === 'ROLL') {
        const next = rollDice(game);
        setGame(next);
        setRollSignal((value) => value + 1);
        return;
      }
      if (game.phase === 'MOVE') {
        const move = chooseBotMove(game, player.botLevel);
        if (!move) return;
        try {
          const next = applyMove(game, move);
          playMoveFeedback(move);
          setGame(next);
        } catch (error) {
          console.warn('[bot] nước đi không hợp lệ', error);
        }
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [screen, game]);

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
    setProfile((prev) =>
      recordMatch(prev, {
        id: game.matchId,
        finishedAt: Date.now(),
        mode: matchMode,
        players: matchPlayers,
        diceMode: game.diceMode,
        winnerSeat,
        winnerCharacter: winnerPlayer?.character ?? null,
        humanWon: winnerPlayer !== null && winnerPlayer.control === 'human',
        turns: game.turnCount,
        kicks: matchKicksRef.current,
        reason: game.endReason,
      })
    );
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

  // Khoá cuộn trang khi đang mở hộp thoại (luật chơi / thành tích) trên thiết bị cảm ứng
  useEffect(() => {
    if (!rulesOpen && recordsTab === null) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [rulesOpen, recordsTab]);

  const handleSceneReady = useCallback(() => {
    setSceneReady(true);
  }, []);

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

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#321E14]">
      {screen !== 'boot' && (
        <div className="absolute inset-0 z-0">
          <ThreeBoardCanvas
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
            onRollDice={handleRoll}
            onSelectHorse={handleSelectHorse}
            onExecuteMove={handleExecuteMove}
            onAmbiguousMove={handleAmbiguousMove}
            onSceneReady={handleSceneReady}
          />
        </div>
      )}

      {screen === 'boot' && (
        <BootScreen
          lang={lang}
          onChangeLang={handleChangeLang}
          sceneReady={sceneReady}
          onComplete={() => setScreen('home')}
        />
      )}

      {screen === 'home' && (
        <HomeScreen
          lang={lang}
          onChangeLang={handleChangeLang}
          onNavigate={handleHomeNavigate}
          seatCharacters={seatCharacters}
          onChangeSeatCharacter={handleSeatCharacterChange}
          playerProfile={profile}
          onOpenRules={() => setRulesOpen(true)}
          onOpenRecords={(tab) => setRecordsTab(tab ?? 'PROFILE')}
          muted={!soundOn}
          onToggleMute={toggleSound}
          onlineEnabled={ONLINE_ENABLED}
          wsConnecting={false}
          serverWaking={false}
        />
      )}

      {screen === 'mode' && (
        <PreGameShell
          lang={lang}
          title={t.modeTitle}
          hint={t.modePickHint}
          onBack={() => setScreen('home')}
        >
          <ModeScreen
            lang={lang}
            onNavigate={handleModeNavigate}
            localDiceMode={setup.diceMode}
            onChangeLocalDiceMode={(mode) => setSetup((prev) => ({ ...prev, diceMode: mode }))}
            botDifficulty={setup.botLevel}
            onChangeBotDifficulty={(diff) => setSetup((prev) => ({ ...prev, botLevel: diff }))}
            playerProfile={profile}
            onStartQuickPlay={startQuickPlay}
            onStartVsAi={handleStartVsAi}
            onlineEnabled={ONLINE_ENABLED}
          />
        </PreGameShell>
      )}

      {screen === 'local_setup' && (
        <PreGameShell
          lang={lang}
          title={t.localSetupTitle}
          onBack={() => setScreen('mode')}
        >
          <LocalSetupScreen
            lang={lang}
            seatCharacters={seatCharacters}
            onChangeSeatCharacter={handleSeatCharacterChange}
            localPlayers={localPlayers}
            onUpdateLocalPlayer={updateLocalPlayer}
            localDiceMode={setup.diceMode}
            onChangeLocalDiceMode={(mode) => setSetup((prev) => ({ ...prev, diceMode: mode }))}
            turnHandoffEnabled={turnHandoffEnabled}
            onChangeTurnHandoffEnabled={handleChangeTurnHandoff}
            onStartLocalCustom={handleStartLocalCustom}
          />
        </PreGameShell>
      )}

      {screen === 'online_entry' &&
        (ONLINE_ENABLED ? (
          <PreGameShell
            lang={lang}
            title={t.onlineEntryTitle}
            onBack={() => setScreen('mode')}
          >
            <OnlineEntryScreen
              lang={lang}
              playerName={playerName}
              onChangePlayerName={setPlayerName}
              joinCodeInput={joinCodeInput}
              onChangeJoinCodeInput={setJoinCodeInput}
              localDiceMode={setup.diceMode}
              onChangeLocalDiceMode={(mode) => setSetup((prev) => ({ ...prev, diceMode: mode }))}
              onlineError={onlineError}
              wsConnecting={false}
              onCreateRoom={notifyOnlineUnavailable}
              onJoinRoom={notifyOnlineUnavailable}
            />
          </PreGameShell>
        ) : (
          <OnlineEntryScaffold lang={lang} onBack={() => setScreen('home')} />
        ))}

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
        <GameHud
          lang={lang}
          game={game}
          moves={moves}
          selectedHorse={selectedHorse}
          selectedDieFilter={selectedDieFilter}
          soundOn={soundOn}
          cameraLocked={cameraLocked}
          onToggleSound={toggleSound}
          onRoll={handleRoll}
          onSelectHorse={handleSelectHorse}
          keyboardMoveIndex={keyboardMoveIndex}
          onSelectDieFilter={(index) => {
            setKeyboardMoveIndex(null);
            setSelectedDieFilter(index);
          }}
          onExecuteMove={handleExecuteMove}
          onResetCamera={() => setCameraResetSignal((value) => value + 1)}
          onZoom={(dir) =>
            setZoomSignal((prev) => ({ dir, seq: (prev?.seq ?? 0) + 1 }))
          }
          onToggleLock={() => setCameraLocked((value) => !value)}
          onRestart={restartCurrentMatch}
          onHome={() => setLeaveConfirm(true)}
        />
      )}

      {screen === 'victory' && game && (
        <VictoryOverlay
          lang={lang}
          game={game}
          onPlayAgain={restartCurrentMatch}
          onHome={goHome}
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
            <div className="text-xs font-extrabold uppercase tracking-widest text-[#5B4435]">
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

      {/* Bảng luật chơi + bảng thành tích */}
      {rulesOpen && <RulesModal lang={lang} onClose={() => setRulesOpen(false)} />}
      {recordsTab !== null && (
        <RecordsModal
          lang={lang}
          profile={profile}
          initialTab={recordsTab}
          onClose={() => setRecordsTab(null)}
        />
      )}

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

      {/* Xác nhận rời ván */}
      {leaveConfirm && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#080E24]/55 p-4">
          <div className="w-full max-w-xs animate-pop-in rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC] p-4 shadow-toy">
            <h3 className="font-display text-base font-black text-[#321E14]">
              {t.leaveConfirmTitle}
            </h3>
            <p className="mt-1 text-xs font-semibold text-[#5B4435]">
              {t.leaveConfirmBody}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setLeaveConfirm(false)}
                className="min-h-[44px] flex-1 rounded-xl border-2 border-[#321E14]/25 bg-[#FFF9ED] px-3 text-xs font-extrabold text-[#321E14] cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={goHome}
                className="min-h-[44px] flex-1 rounded-xl border-2 border-[#321E14] bg-[#F15F57] px-3 text-xs font-extrabold text-[#FAF0DC] cursor-pointer"
              >
                {t.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
