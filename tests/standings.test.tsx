import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BoardFallback } from '../src/components/BoardFallback.tsx';
import { VictoryModal } from '../src/components/GameModals.tsx';
import { RecordsModal } from '../src/components/RecordsModal.tsx';
import { fetchLeaderboard, fetchOnlineReplay } from '../src/game/onlineReplay.ts';
import { EMPTY_PROFILE } from '../src/game/playerProfile.ts';
import { serverStandingsToRows } from '../src/game/onlineStandings.ts';
import type { SeatEndSummary } from '../src/game/protocol.ts';
import {
  createGame,
  legalMoves,
  rankSeats,
  turnCapWinner,
  type GameState,
} from '../src/game/rules.ts';

function noop() {}

test('[req-rule-017][req-rule-018][ac-17][ac-18] VictoryModal renders competitive ties (1, 1, 3) and excludes bots from ranking', () => {
  const s = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty', name: 'Alice' },
      { control: 'bot', character: 'suu', name: 'Bot Green' },
      { control: 'human', character: 'dan', name: 'Bob' },
      { control: 'human', character: 'mao', name: 'Carol' },
    ],
    firstSeat: 0,
    matchId: 'ui-tie',
    seed: 'ui-tie',
  });
  s.horses[2][0] = { ...s.horses[2][0], zone: 'TRACK', progress: 4 }; // 5 pts -> tied #1
  s.horses[3][0] = { ...s.horses[3][0], zone: 'TRACK', progress: 4 }; // 5 pts -> tied #1
  s.horses[1][0] = { ...s.horses[1][0], zone: 'TRACK', progress: 40 }; // bot still excluded

  const ended: GameState = {
    ...s,
    phase: 'ENDED',
    winner: null,
    endReason: 'turn_cap',
    ranking: rankSeats(s),
  };

  const html = renderToStaticMarkup(
    React.createElement(VictoryModal, {
      lang: 'en',
      onChangeLang: noop,
      gameState: ended,
      isOnline: false,
      muted: false,
      onToggleMute: noop,
      onPlayAgain: noop,
      onQuitToTitle: noop,
    })
  );

  // Two tied rank #1 entries, one rank #3, and never rank #2
  assert.equal((html.match(/Tied #1/g) ?? []).length, 2);
  assert.match(html, /Rank #3/);
  assert.doesNotMatch(html, /Rank #2/);
  // Bot is unranked in the excluded section
  assert.match(html, /Bots \(unranked\)/);
  assert.match(html, /data-seat="1" data-rank="excluded"/);
  assert.match(html, /Unranked/);
  assert.doesNotMatch(html, /data-seat="1" data-rank="[0-9]/);
});

test('[req-rule-016][req-rule-018][ac-16] VictoryModal explains bot win and marks bot finished first without ranking it', () => {
  const s = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty', name: 'Alice' },
      { control: 'bot', character: 'suu', name: 'Bot Green' },
      { control: 'off' },
      { control: 'off' },
    ],
    firstSeat: 1,
    matchId: 'ui-bot-win',
    seed: 'ui-bot-win',
  });
  s.horses[1] = [0, 1, 2, 3].map((id) => ({
    id,
    seat: 1,
    zone: 'FINISH',
    progress: [6, 5, 4, 3][id],
    target: [6, 5, 4, 3][id],
    entryOrder: id + 1,
  }));

  const ended: GameState = {
    ...s,
    phase: 'ENDED',
    winner: 1,
    endReason: 'finished',
    ranking: rankSeats(s),
  };

  const html = renderToStaticMarkup(
    React.createElement(VictoryModal, {
      lang: 'en',
      onChangeLang: noop,
      gameState: ended,
      isOnline: false,
      muted: false,
      onToggleMute: noop,
      onPlayAgain: noop,
      onQuitToTitle: noop,
    })
  );

  // Header shows bot won and clarifies player-ranking exclusion
  assert.match(html, /Bot Green wins!/);
  assert.match(html, /Bot won the race — excluded from player rankings/);
  // Human is ranked #1 in player standings
  assert.match(html, /data-seat="0" data-rank="1"/);
  assert.match(html, /Rank #1/);
  // Winning bot stays excluded/unranked with Finished first marker
  assert.match(html, /data-seat="1" data-rank="excluded"/);
  assert.match(html, /Finished first/);
  assert.match(html, /4\/4/);
});

test('[req-rule-018][ac-18] VictoryModal renders forfeited human seats in group b after group a', () => {
  const s = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty', name: 'Alice' },
      { control: 'bot', character: 'suu', name: 'Bot Green' },
      { control: 'human', character: 'dan', name: 'Bob' },
      { control: 'human', character: 'mao', name: 'Carol' },
    ],
    firstSeat: 0,
    matchId: 'ui-forfeit',
    seed: 'ui-forfeit',
  });
  s.horses[0][0] = { ...s.horses[0][0], zone: 'FINISH', progress: 6, target: 6, entryOrder: 1 };

  const ended: GameState = {
    ...s,
    phase: 'ENDED',
    winner: null,
    endReason: 'turn_cap',
    ranking: rankSeats(s, new Set([0])),
  };

  const html = renderToStaticMarkup(
    React.createElement(VictoryModal, {
      lang: 'en',
      onChangeLang: noop,
      gameState: ended,
      isOnline: false,
      muted: false,
      onToggleMute: noop,
      onPlayAgain: noop,
      onQuitToTitle: noop,
    })
  );

  assert.equal((html.match(/Tied #1/g) ?? []).length, 2);
  assert.match(html, /data-seat="0" data-rank="3"/);
  assert.match(html, /Forfeited/);
  assert.match(html, /data-seat="1" data-rank="excluded"/);
});

test('[req-rule-017][ac-17] VictoryModal in src/components/GameModals.tsx names the standings leader at the turn cap and shows a draw only on a tie', () => {
  const make = (human: number, bot: number): GameState => {
    const s = createGame({
      diceMode: 'one',
      seats: [
        { control: 'human', character: 'ty', name: 'Alice' },
        { control: 'bot', character: 'suu', name: 'Bot Green' },
        { control: 'off' },
        { control: 'off' },
      ],
      firstSeat: 0,
      matchId: `ui-cap-${human}-${bot}`,
      seed: `ui-cap-${human}-${bot}`,
    });
    s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: human };
    s.horses[1][0] = { ...s.horses[1][0], zone: 'TRACK', progress: bot };
    return {
      ...s,
      phase: 'ENDED',
      winner: turnCapWinner(s),
      endReason: 'turn_cap',
      endDetail: 'turn_cap',
      ranking: rankSeats(s),
    };
  };
  const render = (gameState: GameState) =>
    renderToStaticMarkup(
      React.createElement(VictoryModal, {
        lang: 'en',
        onChangeLang: noop,
        gameState,
        isOnline: false,
        muted: false,
        onToggleMute: noop,
        onPlayAgain: noop,
        onQuitToTitle: noop,
      })
    );

  const drawCopy = /Draw — turn limit reached/;
  const humanLeads = render(make(30, 10));
  assert.match(humanLeads, /Alice wins!/);
  assert.doesNotMatch(humanLeads, drawCopy);

  const botLeads = render(make(10, 30));
  assert.match(botLeads, /Bot Green wins!/);
  assert.match(botLeads, /excluded from player rankings/);
  assert.doesNotMatch(botLeads, drawCopy);

  const tied = render(make(10, 10));
  assert.match(tied, drawCopy);
});

test('[req-proto-016] serverStandingsToRows in src/game/onlineStandings.ts keeps the server rank, group and seat metadata', () => {
  const s = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty', name: 'Alice' },
      { control: 'bot', character: 'suu', name: 'Bot Green' },
      { control: 'human', character: 'dan', name: 'Bob' },
      { control: 'off' },
    ],
    firstSeat: 0,
    matchId: 'map-rows',
    seed: 'map-rows',
  });
  const summaries: SeatEndSummary[] = [
    { seat: 2, completedPieces: 4, progressPoints: 40, rank: 1, tiedRank: false, forfeited: false, excluded: false },
    { seat: 0, completedPieces: 1, progressPoints: 12, rank: 2, tiedRank: true, forfeited: true, excluded: false },
    { seat: 1, completedPieces: 2, progressPoints: 20, rank: null, tiedRank: false, forfeited: false, excluded: true },
    { seat: 3, completedPieces: 0, progressPoints: 0, rank: null, tiedRank: false, forfeited: false, excluded: true },
  ];
  const rows = serverStandingsToRows(summaries, s);

  assert.deepEqual(
    rows.map((r) => [r.seat, r.rank, r.group, r.isForfeited, r.isExcluded]),
    [
      [2, 1, 'a', false, false],
      [0, 2, 'b', true, false],
      [1, null, 'excluded', false, true],
      [3, null, 'excluded', false, true],
    ]
  );
  assert.equal(rows[0].control, 'human');
  assert.equal(rows[0].character, 'dan');
  assert.equal(rows[1].isTied, true);
  assert.equal(rows[1].tiedRank, 2);
  // The frame carries no seat metadata, so an off seat is joined as `off`, not invented.
  assert.equal(rows[3].control, 'off');
});

test('[req-proto-016][req-seat-011][ac-31] online results in src/components/GameModals.tsx render server standings without a rematch affordance', () => {
  const s = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty', name: 'Alice' },
      { control: 'bot', character: 'suu', name: 'Bot Green' },
      { control: 'human', character: 'dan', name: 'Bob' },
      { control: 'human', character: 'mao', name: 'Carol' },
    ],
    firstSeat: 0,
    matchId: 'ui-online-end',
    seed: 'ui-online-end',
  });
  // Locally seat 0 leads, so any rank shown for another seat must come from the server frame.
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 40 };
  const ended: GameState = {
    ...s,
    phase: 'ENDED',
    winner: null,
    endReason: 'turn_cap',
    ranking: rankSeats(s),
  };
  const rows = serverStandingsToRows(
    [
      { seat: 3, completedPieces: 2, progressPoints: 22, rank: 1, tiedRank: false, forfeited: false, excluded: false },
      { seat: 0, completedPieces: 0, progressPoints: 9, rank: 2, tiedRank: false, forfeited: true, excluded: false },
    ],
    ended
  );

  const html = renderToStaticMarkup(
    React.createElement(VictoryModal, {
      lang: 'en',
      onChangeLang: noop,
      gameState: ended,
      serverStandings: rows,
      isOnline: true,
      muted: false,
      onToggleMute: noop,
      onPlayAgain: noop,
      onQuitToTitle: noop,
      canReplay: true,
      onOpenReplay: noop,
    })
  );

  assert.match(html, /data-seat="3" data-rank="1"/);
  assert.match(html, /data-seat="0" data-rank="2"/);
  assert.match(html, /Forfeited/);
  // A finished room has no rematch transition, so no play-again button and no lobby button.
  assert.doesNotMatch(html, /data-start="true"/);
  assert.match(html, /finished its match/);
  assert.match(html, /Replay/);
  assert.doesNotMatch(html, /data-testid="online-replay-unavailable"/);
  // DIA-157: a failed/expired replay fetch must explain why instead of hiding the button silently.
  const unavailableHtml = renderToStaticMarkup(
    React.createElement(VictoryModal, {
      lang: 'en',
      onChangeLang: noop,
      gameState: ended,
      serverStandings: rows,
      isOnline: true,
      muted: false,
      onToggleMute: noop,
      onPlayAgain: noop,
      onQuitToTitle: noop,
      canReplay: false,
      replayUnavailable: true,
      onOpenReplay: noop,
    })
  );
  assert.match(unavailableHtml, /data-testid="online-replay-unavailable"/);
  assert.match(unavailableHtml, /Replay unavailable \(expired or not authorized\)/);
  assert.doesNotMatch(unavailableHtml, /Replay<\/button>/);
  // The local kick tally is not known online, so it is not claimed.
  assert.doesNotMatch(html, /kicks/);
});

test('[req-cli-018][ac-32] BoardFallback in src/components/BoardFallback.tsx lists pads and the 3D retry while the scene is gone', () => {
  const s = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty', name: 'Alice' },
      { control: 'bot', character: 'suu', name: 'Bot Green' },
      { control: 'off' },
      { control: 'off' },
    ],
    firstSeat: 0,
    matchId: 'fb-2d',
    seed: 'fb-2d',
  });
  const moveState: GameState = {
    ...s,
    phase: 'MOVE',
    lastDice: [6],
    rollsThisTurn: 1,
    roll: { id: 1, dice: [6], used: [false], mode: null, reachedGate: [] },
  };
  moveState.horses[0][0] = { ...moveState.horses[0][0], zone: 'TRACK', progress: 4 };
  const moves = legalMoves(moveState);
  const pads = new Set(moves.map((m) => `${m.seat}:${m.horseId}:${m.toZone}:${m.toProgress}`));

  const html = renderToStaticMarkup(
    React.createElement(BoardFallback, {
      lang: 'en',
      gameState: moveState,
      legalMoves: moves,
      canHumanAct: true,
      reason: 'context-lost',
      onRoll: noop,
      onExecuteMove: noop,
      onRetry3D: noop,
    })
  );

  assert.match(html, /data-testid="board-fallback"/);
  assert.match(html, /3D drawing context was lost/);
  assert.match(html, /Retry 3D/);
  assert.match(html, /Legal moves/);
  assert.equal((html.match(/data-testid="board-fallback-move"/g) ?? []).length, pads.size);
  // One horse is on the track (Move 6 steps) and the rest deploy from the yard.
  assert.match(html, /Move 6 steps/);
  assert.match(html, /Deploy/);

  const idleHtml = renderToStaticMarkup(
    React.createElement(BoardFallback, {
      lang: 'en',
      gameState: moveState,
      legalMoves: moves,
      canHumanAct: false,
      reason: 'no-webgl',
      onRoll: noop,
      onExecuteMove: noop,
      onRetry3D: noop,
    })
  );
  assert.doesNotMatch(idleHtml, /data-testid="board-fallback-move"/);
  assert.match(idleHtml, /Waiting for the turn/);
});

test('test-unit-064 [req-be-004][r-adr-0042] fetchOnlineReplay distinguishes forbidden, unavailable and valid archives', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('forbidden', { status: 403 })) as typeof fetch;
    assert.deepEqual(await fetchOnlineReplay('https://worker.test', 'm1'), {
      ok: false,
      reason: 'forbidden',
    });

    globalThis.fetch = (async () => new Response('missing', { status: 404 })) as typeof fetch;
    assert.deepEqual(await fetchOnlineReplay('https://worker.test', 'm1'), {
      ok: false,
      reason: 'unavailable',
    });

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ match: null, events: [] }), { status: 200 })) as typeof fetch;
    assert.deepEqual(await fetchOnlineReplay('https://worker.test', 'm1'), {
      ok: false,
      reason: 'unavailable',
    });

    const match = { id: 'm1', rules_version: '1.0.0', started_at: 1 };
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ match, events: [{ seq: 1, type: 'matchended', at: 2, payload: '{}' }] }), {
        status: 200,
      })) as typeof fetch;
    assert.deepEqual(await fetchOnlineReplay('https://worker.test', 'm1'), {
      ok: true,
      match,
      events: [{ seq: 1, type: 'matchended', at: 2, payload: '{}' }],
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('test-unit-065 [req-prod-004][req-prod-009] fetchLeaderboard distinguishes disabled, error, empty and success; RecordsModal SSR shows loading vs local hint', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('disabled', { status: 403 })) as typeof fetch;
    assert.deepEqual(await fetchLeaderboard('https://worker.test'), { ok: false, reason: 'disabled' });

    globalThis.fetch = (async () => new Response('boom', { status: 500 })) as typeof fetch;
    assert.deepEqual(await fetchLeaderboard('https://worker.test'), { ok: false, reason: 'error' });

    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    assert.deepEqual(await fetchLeaderboard('https://worker.test'), { ok: false, reason: 'error' });

    globalThis.fetch = (async () => new Response(JSON.stringify({}), { status: 200 })) as typeof fetch;
    assert.deepEqual(await fetchLeaderboard('https://worker.test'), { ok: false, reason: 'error' });

    const entries = [
      { account_id: 'acc_veteran', points: 30, games: 12, wins: 6, updated_at: 1, display_name: 'Veteran', mascot: 'ty' },
    ];
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ entries }), { status: 200 })) as typeof fetch;
    assert.deepEqual(await fetchLeaderboard('https://worker.test'), { ok: true, entries });

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ entries: [] }), { status: 200 })) as typeof fetch;
    assert.deepEqual(await fetchLeaderboard('https://worker.test'), { ok: true, entries: [] });
  } finally {
    globalThis.fetch = originalFetch;
  }

  // SSR never runs effects: with an API configured the tab must show the loading
  // line (not an empty leaderboard), and without one the local-only hint.
  const base = {
    open: true,
    initialTab: 'LEADERBOARD' as const,
    lang: 'vn' as const,
    playerProfile: EMPTY_PROFILE,
    favoriteCharacter: 'ty' as const,
    onClose: noop,
    onSaveProfile: noop,
  };
  const loadingHtml = renderToStaticMarkup(
    <RecordsModal {...base} apiBaseUrl="https://worker.test" />,
  );
  assert.ok(loadingHtml.includes('Đang tải bảng xếp hạng'), 'SSR shows the loading line while fetching');
  assert.ok(loadingHtml.includes('data-testid="leaderboard-status"'), 'status line is testable');
  assert.ok(!loadingHtml.includes('data-testid="leaderboard-retry"'), 'no retry button while loading');
  assert.ok(!loadingHtml.includes('Chưa có người chơi đủ điều kiện hiển thị'), 'loading is not the empty state');

  const localHtml = renderToStaticMarkup(<RecordsModal {...base} />);
  assert.ok(
    localHtml.includes('Bảng xếp hạng trực tuyến chưa được kết nối'),
    'without an API the tab explains records are local-only',
  );
});
