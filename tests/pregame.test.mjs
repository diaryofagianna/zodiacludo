import assert from 'node:assert/strict';
import {
  extractRoomCode,
  isValidRoomCode,
  ONLINE_ENABLED,
} from '../src/components/screens/roomCode.ts';
import {
  GUEST_ID_STORAGE_KEY,
  generateGuestId,
  isValidUuidV4,
  loadOrCreateGuestId,
} from '../src/game/guestId.ts';
import { DEFAULT_SEAT_CHARACTERS } from '../src/game/characters.ts';
import { createGame } from '../src/game/rules.ts';
import { I18N, createLocalizedPlayers, isDefaultPlayerName } from '../src/i18n.ts';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

check('[req-prod-011] online rooms stay disabled until a backend exists', () => {
  assert.equal(ONLINE_ENABLED, false);
});

check('[req-prod-011][r-adr-0024] extractRoomCode pulls 6-char codes from text, links and phrases', () => {
  assert.equal(extractRoomCode(''), '');
  assert.equal(extractRoomCode('   '), '');
  assert.equal(extractRoomCode('k7m2qx'), 'K7M2QX');
  assert.equal(extractRoomCode('  k7m2qx  '), 'K7M2QX');
  assert.equal(extractRoomCode('abcdefgh'), 'ABCDEF');
  assert.equal(extractRoomCode('https://zodiacludo.example/?room=k7m2qx'), 'K7M2QX');
  assert.equal(extractRoomCode('https://zodiacludo.example/play?lang=vi&room=ab12cd'), 'AB12CD');
  assert.equal(extractRoomCode('https://zodiacludo.example/?room=k7m2qx-extra'), 'K7M2QX');
  assert.equal(extractRoomCode('Mã phòng: k7m2qx'), 'K7M2QX');
  assert.equal(extractRoomCode('room: zz99yy'), 'ZZ99YY');
  assert.equal(extractRoomCode('mã   a1b2c3'), 'A1B2C3');
  assert.equal(extractRoomCode('комната q1w2e3'), 'Q1W2E3');
  assert.equal(extractRoomCode('phòng: 98ZX76'), '98ZX76');
  assert.equal(extractRoomCode('hello world random prose'), '');
  assert.equal(isValidRoomCode('K7M2QX'), true);
  assert.equal(isValidRoomCode('k7m2qx'), true);
  assert.equal(isValidRoomCode('K7M2Q'), false);
  assert.equal(isValidRoomCode('K7M2QX9'), false);
  assert.equal(isValidRoomCode('K7M-2Q'), false);
});

check('[req-prod-005][req-prod-010] createLocalizedPlayers localizes names and keeps 1 human + 3 bots', () => {
  const vn = createLocalizedPlayers('vn');
  assert.equal(vn[3].control, 'human');
  assert.equal(vn[3].name, I18N.vn.defaultPlayerYou(I18N.vn.seatNames[3]));
  for (const seat of [0, 1, 2]) {
    assert.equal(vn[seat].control, 'bot');
    assert.equal(vn[seat].name, I18N.vn.defaultPlayerBot(I18N.vn.seatNames[seat]));
    assert.equal(vn[seat].seat, seat);
  }
  for (const seat of [0, 1, 2, 3]) {
    assert.equal(vn[seat].character, DEFAULT_SEAT_CHARACTERS[seat]);
  }

  const en = createLocalizedPlayers('en', undefined, '  Alex  ', 'casual');
  assert.equal(en[3].name, 'Alex');
  assert.equal(en[0].name, I18N.en.defaultPlayerBot(I18N.en.seatNames[0]));
  assert.equal(en[0].botDifficulty, 'casual');
  assert.equal(en[3].botDifficulty, 'casual');

  const ru = createLocalizedPlayers('ru', { 0: 'ty', 1: 'suu', 2: 'dan', 3: 'mao' });
  assert.equal(ru[3].character, 'mao');
  assert.equal(ru[3].name, I18N.ru.defaultPlayerYou(I18N.ru.seatNames[3]));
});

check('[req-prod-005][req-cli-011] isDefaultPlayerName recognizes generated names in every language only', () => {
  for (const lang of ['vn', 'en', 'ru']) {
    const t = I18N[lang];
    assert.equal(isDefaultPlayerName(0, t.defaultPlayerBot(t.seatNames[0])), true);
    assert.equal(isDefaultPlayerName(1, t.defaultPlayerHuman(t.seatNames[1])), true);
    assert.equal(isDefaultPlayerName(3, t.defaultPlayerYou(t.seatNames[3])), true);
  }
  assert.equal(isDefaultPlayerName(0, ''), true);
  assert.equal(isDefaultPlayerName(0, '   '), true);
  assert.equal(isDefaultPlayerName(0, 'Minh Anh'), false);
  // Tên mặc định của ghế khác không bị coi là mặc định của ghế này
  assert.equal(isDefaultPlayerName(0, I18N.vn.defaultPlayerBot(I18N.vn.seatNames[1])), false);
});

check('[req-prod-005][req-prod-010] engine keeps localized names, control and bot level from local setup', () => {
  const players = createLocalizedPlayers('en', undefined, 'Alex', 'casual');
  players[0] = { ...players[0], control: 'human', name: 'Sam' };
  players[1] = { ...players[1], control: 'off' };
  const seats = [0, 1, 2, 3].map((seat) => {
    const p = players[seat];
    if (p.control === 'off') return { control: 'off' };
    return {
      control: p.control,
      botLevel: p.botDifficulty,
      character: p.character,
      name: p.name,
    };
  });
  const game = createGame({ diceMode: 'one', seats });
  assert.equal(game.currentSeat, 0);
  assert.equal(game.players[0].name, 'Sam');
  assert.equal(game.players[0].control, 'human');
  assert.equal(game.players[1].control, 'off');
  assert.equal(game.players[2].name, I18N.en.defaultPlayerBot(I18N.en.seatNames[2]));
  assert.equal(game.players[2].botLevel, 'casual');
  assert.equal(game.players[3].name, 'Alex');
  assert.equal(game.players[3].control, 'human');
});

check('[req-prod-002][ac-02] test-unit-001: guest id is UUID v4, persisted locally, and degrades safely', () => {
  const first = generateGuestId();
  const second = generateGuestId();
  assert.equal(isValidUuidV4(first), true);
  assert.equal(isValidUuidV4(second), true);
  assert.notEqual(first, second);
  assert.equal(isValidUuidV4('not-a-uuid'), false);
  assert.equal(isValidUuidV4('00000000-0000-1000-8000-000000000000'), false); // v1 rejected

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, v);
    },
  };
  const created = loadOrCreateGuestId(mockStorage);
  assert.equal(isValidUuidV4(created), true);
  assert.equal(store.get(GUEST_ID_STORAGE_KEY), created);
  assert.equal(loadOrCreateGuestId(mockStorage), created);

  // Uppercase stored UUID v4 is preserved and normalized to lowercase.
  const upperId = created.toUpperCase();
  store.set(GUEST_ID_STORAGE_KEY, upperId);
  assert.equal(loadOrCreateGuestId(mockStorage), created.toLowerCase());

  // Corrupted or non-v4 stored value is replaced with a fresh UUID v4.
  store.set(GUEST_ID_STORAGE_KEY, 'corrupted-value');
  const recovered = loadOrCreateGuestId(mockStorage);
  assert.equal(isValidUuidV4(recovered), true);
  assert.notEqual(recovered, 'corrupted-value');
  assert.equal(store.get(GUEST_ID_STORAGE_KEY), recovered);

  // Null and omitted storage (Node/SSR without window) still return a valid UUID v4.
  assert.equal(isValidUuidV4(loadOrCreateGuestId(null)), true);
  assert.equal(isValidUuidV4(loadOrCreateGuestId()), true);

  // Throwing storage degrades cleanly without crashing.
  const failingStorage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.equal(isValidUuidV4(loadOrCreateGuestId(failingStorage)), true);

  // Fallback path when crypto.randomUUID is unavailable (uses crypto.getRandomValues).
  const origCryptoDesc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: {
        getRandomValues(arr) {
          for (let i = 0; i < arr.length; i++) arr[i] = (i * 17 + 0xab) & 0xff;
          return arr;
        },
      },
    });
    const fallbackId = generateGuestId();
    assert.equal(isValidUuidV4(fallbackId), true);

    // When WebCrypto is completely unavailable, fail loudly instead of using Math.random/Date.now.
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: undefined,
    });
    assert.throws(() => generateGuestId(), /WebCrypto/);
  } finally {
    if (origCryptoDesc) {
      Object.defineProperty(globalThis, 'crypto', origCryptoDesc);
    }
  }
});

console.log(`\n${passed} tests passed`);
