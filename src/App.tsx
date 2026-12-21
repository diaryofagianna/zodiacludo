import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BootScreen } from './components/BootScreen.tsx';
import { GameHud } from './components/GameHud.tsx';
import { RecordsModal, type RecordsTab } from './components/RecordsModal.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import { HomeScreen } from './components/screens/HomeScreen.tsx';
import { ModeScreen } from './components/screens/ModeScreen.tsx';
import { OnlineEntryScreen } from './components/screens/OnlineEntryScreen.tsx';
import { PreGameShell } from './components/screens/PreGameShell.tsx';
import { ONLINE_ENABLED, type PreGameScreen } from './components/screens/roomCode.ts';
import { SetupScreen, DEFAULT_SETUP, seatsForPlayers, type SetupConfig } from './components/SetupScreen.tsx';
import { VictoryOverlay } from './components/VictoryOverlay.tsx';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from './game/characters.ts';
import type { SeatIndex } from './game/boardGeometry.ts';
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
  type GameState,
  type MoveOption,
  type SeatConfig,
} from './game/rules.ts';
import { I18N, normalizeLang, type Lang } from './i18n.ts';
import { ThreeBoardCanvas, type SceneMode } from './scene/ThreeBoardCanvas.tsx';
import { soundFx } from './utils/sound.ts';

type Screen = 'boot' | 'home' | 'mode' | 'online_entry' | 'setup' | 'playing' | 'victory';

const LANG_STORAGE_KEY = 'zodiacludo.lang';
const SOUND_STORAGE_KEY = 'zodiacludo.sound';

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

  const beginMatch = useCallback(
    (config: SetupConfig) => {
      matchKicksRef.current = 0;
      recordedMatchRef.current = null;
      const active = seatsForPlayers(config.players);
      const seats = ([0, 1, 2, 3] as SeatIndex[]).map((seat): SeatConfig => {
        if (!active.includes(seat)) return { control: 'off' };
        const isBot = config.mode === 'bot' && seat !== 0;
        return {
          control: isBot ? 'bot' : 'human',
          botLevel: config.botLevel,
          character: seatCharacters[seat] ?? DEFAULT_SEAT_CHARACTERS[seat],
        };
      }) as [SeatConfig, SeatConfig, SeatConfig, SeatConfig];

      const firstSeat =
        config.firstSeat === 'random'
          ? active[Math.floor(Math.random() * active.length)]
          : config.firstSeat;

      soundFx.unlock();
      setGame(
        createGame({
          diceMode: config.diceMode,
          seats,
          firstSeat,
        })
      );
      setSelectedHorse(null);
      setSelectedDieFilter(null);
      setAmbiguousMoves(null);
      setRollSignal(0);
      setCameraLocked(false);
      setScreen('playing');
    },
    [seatCharacters]
  );

  // Bắt đầu theo cấu hình hiện tại trong SetupScreen
  const startMatch = useCallback(() => beginMatch(setup), [beginMatch, setup]);

  // Chơi nhanh từ ModeScreen: 1 người + 1 bot, dùng luật xúc xắc / độ khó đang chọn
  const startQuickPlay = useCallback(
    () => beginMatch({ ...setup, mode: 'bot', players: 2, firstSeat: 'random' }),
    [beginMatch, setup]
  );

  const goHome = useCallback(() => {
    setGame(null);
    setSelectedHorse(null);
    setSelectedDieFilter(null);
    setAmbiguousMoves(null);
    setLeaveConfirm(false);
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
      setScreen('online_entry');
      return;
    }
    if (target === 'LOCAL_SETUP') {
      setSetup((prev) => ({ ...prev, mode: 'local' }));
      setScreen('setup');
    }
  }, []);

  const handleHomeNavigate = useCallback((target: PreGameScreen) => {
    setScreen(target === 'MODE' ? 'mode' : 'online_entry');
  }, []);

  const handleSeatCharacterChange = useCallback(
    (seat: SeatIndex, character: CharacterId) => {
      setSeatCharacters((prev) => ({ ...prev, [seat]: character }));
    },
    []
  );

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
          onChangeLang={setLang}
          sceneReady={sceneReady}
          onComplete={() => setScreen('home')}
        />
      )}

      {screen === 'home' && (
        <HomeScreen
          lang={lang}
          onChangeLang={setLang}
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

      {screen === 'online_entry' && (
        <OnlineEntryScreen lang={lang} onBack={() => setScreen('home')} />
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
          onRestart={startMatch}
          onHome={() => setLeaveConfirm(true)}
        />
      )}

      {screen === 'victory' && game && (
        <VictoryOverlay
          lang={lang}
          game={game}
          onPlayAgain={startMatch}
          onHome={goHome}
        />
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
