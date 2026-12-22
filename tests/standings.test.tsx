import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { VictoryModal } from '../src/components/GameModals.tsx';
import { VictoryOverlay } from '../src/components/VictoryOverlay.tsx';
import { createGame, rankSeats, turnCapWinner, type GameState } from '../src/game/rules.ts';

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
      isHost: true,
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
      isHost: true,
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

  const overlayHtml = renderToStaticMarkup(
    React.createElement(VictoryOverlay, {
      lang: 'en',
      game: ended,
      onPlayAgain: noop,
      onHome: noop,
    })
  );
  assert.match(overlayHtml, /Bot won the race — excluded from player rankings/);
  assert.match(overlayHtml, /data-seat="0" data-rank="1"/);
  assert.match(overlayHtml, /data-seat="1" data-rank="excluded"/);
  assert.match(overlayHtml, /Finished first/);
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
      isHost: true,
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

test('[req-rule-017][ac-17] VictoryOverlay names the standings leader at the turn cap and shows a draw only on a tie', () => {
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
  const render = (game: GameState) =>
    renderToStaticMarkup(
      React.createElement(VictoryOverlay, { lang: 'en', game, onPlayAgain: noop, onHome: noop })
    );

  const humanLeads = render(make(30, 10));
  assert.match(humanLeads, /wins!/);
  assert.doesNotMatch(humanLeads, /tied at the top/);

  const botLeads = render(make(10, 30));
  assert.match(botLeads, /The bot wins!/);
  assert.doesNotMatch(botLeads, /tied at the top/);

  const tied = render(make(10, 10));
  assert.match(tied, /tied at the top/);
});
