import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CLOCKWISE_SEATS, type SeatIndex } from '../game/boardGeometry.ts';
import { chooseBotChain, resolveBotActionDelayMs } from '../game/bot.ts';
import { recordMatch, type MatchRecord, type PlayerProfile } from '../game/playerProfile.ts';
import {
  apply,
  createGame,
  legalMoves,
  type DiceMode,
  type GameCommand,
  type GameConfig,
  type GameState,
  type MoveOption,
  type SeatConfig,
} from '../game/rules.ts';
import type { GameLogEntry } from '../i18n.ts';
import { soundFx } from '../utils/sound.ts';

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

/**
 * Distinct destination pads for one horse. Two dice can land a horse on the same
 * cell with different die usage (sum vs split); the player only picks a destination,
 * so such moves collapse into one pad and the first option is applied.
 */
export function groupMovesByDestination(moves: readonly MoveOption[]): MoveOption[][] {
  const groups = new Map<string, MoveOption[]>();
  for (const move of moves) {
    const key = `${move.toZone}:${move.toProgress}`;
    const existing = groups.get(key);
    if (existing) existing.push(move);
    else groups.set(key, [move]);
  }
  return [...groups.values()];
}

export function playMoveFeedback(move: MoveOption): void {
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

export interface UseGameSessionOptions {
  isPlayingScreen: boolean;
  pauseOpen: boolean;
  turnHandoffEnabled: boolean;
  onVictory: () => void;
  onRecordMatch: (updater: (prev: PlayerProfile) => PlayerProfile) => void;
  onSessionStarted: () => void;
  /** req-eng-009: when false, bot actions run without the 600–900ms pacing delay (simulations). */
  botDelayEnabled?: boolean;
}

export function useGameSession({
  isPlayingScreen,
  pauseOpen,
  turnHandoffEnabled,
  onVictory,
  onRecordMatch,
  onSessionStarted,
  botDelayEnabled = true,
}: UseGameSessionOptions) {
  const [game, setGame] = useState<GameState | null>(null);
  const [matchKind, setMatchKind] = useState<'setup' | 'local'>('setup');
  const [selectedHorse, setSelectedHorse] = useState<{ seat: SeatIndex; horseId: number } | null>(null);
  const [selectedDieFilter, setSelectedDieFilter] = useState<number | null>(null);
  const [keyboardMoveIndex, setKeyboardMoveIndex] = useState<number | null>(null);
  const [ambiguousMoves, setAmbiguousMoves] = useState<MoveOption[] | null>(null);
  const [rollSignal, setRollSignal] = useState(0);
  const [matchLogs, setMatchLogs] = useState<GameLogEntry[]>([]);
  const [kicksBySeat, setKicksBySeat] = useState<Partial<Record<SeatIndex, number>>>({});
  const [handoffPendingSeat, setHandoffPendingSeat] = useState<SeatIndex | null>(null);
  const [lastMatchRecord, setLastMatchRecord] = useState<MatchRecord | null>(null);

  const matchKicksRef = useRef(0);
  const kicksBySeatRef = useRef<Partial<Record<SeatIndex, number>>>({});
  const replayConfigRef = useRef<GameConfig | null>(null);
  const replayCommandsRef = useRef<GameCommand[]>([]);
  const logSeqRef = useRef(0);
  const recordedMatchRef = useRef<string | null>(null);
  const lastHandoffSeatRef = useRef<SeatIndex | null>(null);
  const lastHandoffTurnKeyRef = useRef<string>('');
  const botChainQueueRef = useRef<MoveOption[]>([]);

  const moves = useMemo(() => (game ? legalMoves(game) : []), [game]);
  const currentPlayer = game ? game.players[game.currentSeat] : null;
  const canHumanAct =
    game !== null &&
    isPlayingScreen &&
    game.phase !== 'ENDED' &&
    currentPlayer !== null &&
    currentPlayer.control === 'human';

  const pushLog = useCallback((entry: Omit<GameLogEntry, 'id'>) => {
    logSeqRef.current += 1;
    const id = `log-${logSeqRef.current}`;
    setMatchLogs((prev) => [{ ...entry, id }, ...prev].slice(0, 30));
  }, []);

  const commitRoll = useCallback(
    (actingSeat: SeatIndex, next: GameState) => {
      const skipped = next.phase === 'ROLL' && next.currentSeat !== actingSeat;
      if (skipped) soundFx.playNoMoves();
      replayCommandsRef.current.push({ type: 'roll' });
      pushLog({
        seat: actingSeat,
        kind: skipped ? 'skip' : 'roll',
        dice: next.lastDice,
      });
      setGame(next);
      setRollSignal((value) => value + 1);
    },
    [pushLog]
  );

  const commitMove = useCallback(
    (move: MoveOption, next: GameState, countPlayerKicks: boolean) => {
      playMoveFeedback(move);
      replayCommandsRef.current.push({ type: 'move', move });
      if (move.kicks.length > 0) {
        if (countPlayerKicks) {
          matchKicksRef.current += move.kicks.length;
        }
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
      setGame(next);
    },
    [pushLog]
  );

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
      setMatchLogs([]);
      logSeqRef.current = 0;
      soundFx.unlock();
      setMatchKind(kind);

      const { matchId, seed } = createLocalMatchIdentity();
      const config: GameConfig = { diceMode, seats, firstSeat, matchId, seed };
      const initial = createGame(config);
      replayConfigRef.current = config;
      replayCommandsRef.current = [];

      setGame(initial);
      setSelectedHorse(null);
      setSelectedDieFilter(null);
      setKeyboardMoveIndex(null);
      setAmbiguousMoves(null);
      setRollSignal(0);
      setHandoffPendingSeat(null);
      lastHandoffSeatRef.current = null;
      lastHandoffTurnKeyRef.current = '';
      botChainQueueRef.current = [];
      onSessionStarted();
    },
    [onSessionStarted]
  );

  const resetSession = useCallback(() => {
    setGame(null);
    setSelectedHorse(null);
    setSelectedDieFilter(null);
    setKeyboardMoveIndex(null);
    setAmbiguousMoves(null);
    setHandoffPendingSeat(null);
    lastHandoffSeatRef.current = null;
    lastHandoffTurnKeyRef.current = '';
    botChainQueueRef.current = [];
  }, []);

  const handleRoll = useCallback(() => {
    if (!game || game.phase !== 'ROLL') return;
    if (game.players[game.currentSeat].control !== 'human') return;
    const actingSeat = game.currentSeat;
    soundFx.unlock();
    soundFx.playDiceRoll();
    const { state: next } = apply(game, { type: 'roll' });
    commitRoll(actingSeat, next);
    setSelectedHorse(null);
    setSelectedDieFilter(null);
  }, [game, commitRoll]);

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
      commitMove(move, next, true);
      setSelectedHorse(null);
      setSelectedDieFilter(null);
      setAmbiguousMoves(null);
    },
    [game, commitMove]
  );

  /**
   * Tap on a horse: move it immediately when it has a single destination pad;
   * when it has two or more possible destinations, arm the tap-a-destination
   * selection instead. Tapping the armed horse again (or Escape) clears it.
   */
  const handleSelectHorse = useCallback(
    (seat: SeatIndex, horseId: number) => {
      if (!game || game.phase !== 'MOVE') return;
      if (game.players[game.currentSeat].control !== 'human') return;
      if (seat !== game.currentSeat) return;
      const horseMoves = moves.filter((m) => m.seat === seat && m.horseId === horseId);
      if (horseMoves.length === 0) return;
      const destinations = groupMovesByDestination(horseMoves);
      if (destinations.length === 1) {
        setSelectedHorse(null);
        setSelectedDieFilter(null);
        handleExecuteMove(destinations[0][0]);
        return;
      }
      soundFx.playSelect();
      setSelectedDieFilter(null);
      setSelectedHorse((prev) =>
        prev && prev.seat === seat && prev.horseId === horseId ? null : { seat, horseId }
      );
    },
    [game, moves, handleExecuteMove]
  );

  /** Handles a tap on a destination pad: each pad is one distinct destination. */
  const handleAmbiguousMove = useCallback(
    (options: MoveOption[]) => {
      if (options.length === 0) return;
      // A pad groups moves with the same destination; keep the first option and let
      // the engine use the die combination it represents (sum or split).
      handleExecuteMove(options[0]);
    },
    [handleExecuteMove]
  );

  // Reset keyboard cursor when selected horse changes
  useEffect(() => {
    setKeyboardMoveIndex(null);
  }, [selectedHorse]);

  // Bot turn execution loop (620–880 ms pacing)
  useEffect(() => {
    if (!isPlayingScreen || pauseOpen || !game || game.phase === 'ENDED') return;
    const player = game.players[game.currentSeat];
    if (player.control !== 'bot') return;

    const delay = resolveBotActionDelayMs(Math.random, botDelayEnabled);
    const timer = window.setTimeout(() => {
      if (game.phase === 'ROLL') {
        const actingSeat = game.currentSeat;
        soundFx.playDiceRoll();
        const { state: next } = apply(game, { type: 'roll' });
        commitRoll(actingSeat, next);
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
          commitMove(move, next, false);
        } catch (error) {
          botChainQueueRef.current = [];
          console.warn('[bot] nước đi không hợp lệ', error);
        }
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [isPlayingScreen, pauseOpen, game, commitRoll, commitMove, botDelayEnabled]);

  // Pass-and-play turn handoff interstitial
  useEffect(() => {
    if (!isPlayingScreen || matchKind !== 'local' || !turnHandoffEnabled) {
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
  }, [game, matchKind, isPlayingScreen, turnHandoffEnabled]);

  // Record finished match once per matchId with its deterministic command log
  useEffect(() => {
    if (!isPlayingScreen || !game || game.phase !== 'ENDED') return;
    if (recordedMatchRef.current === game.matchId) return;
    recordedMatchRef.current = game.matchId;

    const winnerSeat = game.winner;
    const winnerPlayer = winnerSeat !== null ? game.players[winnerSeat] : null;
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
    const commandLog =
      replayConfigRef.current && replayCommandsRef.current.length > 0
        ? {
            config: replayConfigRef.current,
            commands: [...replayCommandsRef.current],
          }
        : undefined;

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
      ...(commandLog ? { commandLog } : {}),
    };
    setLastMatchRecord(record);
    onRecordMatch((prev) => recordMatch(prev, record));
  }, [game, isPlayingScreen, onRecordMatch]);

  // Brief celebration pause after the final move before switching to victory screen
  useEffect(() => {
    if (!isPlayingScreen || !game || game.phase !== 'ENDED') return;
    const timer = window.setTimeout(() => {
      onVictory();
      soundFx.playVictory();
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [isPlayingScreen, game, onVictory]);

  return {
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
    clearHandoff: useCallback(() => setHandoffPendingSeat(null), []),
    lastMatchRecord,
    launchGame,
    resetSession,
    handleRoll,
    handleSelectHorse,
    handleExecuteMove,
    handleAmbiguousMove,
  };
}
