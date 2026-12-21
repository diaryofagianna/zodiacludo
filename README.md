<p align="center">
  <img src="./docs/assets/cover.jpg" alt="zodiac ludo — 3d vietnamese zodiac horse race cover" width="100%" />
</p>

<h1 align="center">zodiac ludo</h1>

<p align="center">
  <em>a little horse race, a lot of fun.</em>
</p>

<p align="center">
  <a href="https://ais-pre-cr4iz5sku6vks73nj524p3-15940858087.asia-southeast1.run.app/"><strong>play live demo</strong></a>
  ·
  <a href="#quick-start">quick start</a>
  ·
  <a href="#what-works-now">features</a>
  ·
  <a href="./docs/50-test-strategy.md">test strategy</a>
  ·
  <a href="./docs/privacy-policy.md">privacy policy</a>
</p>

3d ludo-style horse race themed on the 12 vietnamese zodiac animals. built with react + typescript + vite + three.js, with a pure, deterministic rules engine that runs in the browser (and is ready to be shared with a server later).

this repository started as a documentation-first project (19 specs + 40 adrs in `docs/`, written in vietnamese) plus a partial dump of scene/ui files. this branch scaffolds the vite project, restores the missing modules, and wires a playable local app shell.

## demo preview

<p align="center">
  <img src="./docs/assets/demo.gif" alt="zodiac ludo live gameplay walkthrough" width="800" />
</p>

- **official demo:** https://diaryofagianna.github.io/zodiacludo/
- **social preview (1200×630):** [`public/social-preview.jpg`](./public/social-preview.jpg) — served at `/social-preview.jpg` for opengraph/twitter link cards and ready to upload under github *settings → social preview*.

## quick start

```bash
npm install
npm run dev             # http://localhost:3000
npm run build           # tsc --noEmit && vite build → dist/
npm run preview         # serve the production build
npm test                # 48 core rules/assets/pregame/retry tests (node >= 22)
npm run test:v11        # 9 v1.1 engine/command/commit-reveal tests
npm run test:fixtures   # 12 canonical json rule fixtures
npm run test:standings  # 4 VictoryModal/VictoryOverlay ssr tests
npm run test:sim        # dice fairness (10^6 rolls chi-square) + 2,200 bot games
npm run check:bundles   # verify docs/22 gzip bundle limits after build
```

requirements: node 22+ (the test script imports `.ts` files directly via node's type stripping).

## what works now

| mode | status |
| --- | --- |
| boot screen (interactive clay earth 3d scene + 4 orbiting zodiac mascots) | ✅ |
| home showcase (3d board + sleepy goat stage) | ✅ |
| play vs bot — 2/3/4 seats, `casual` / `smart` bots | ✅ offline, local |
| pass & play — 2–4 humans on one device | ✅ local |
| 1-die / 2-dice variants (sum, split, maximal chains, bonus rolls) | ✅ |
| 12 zodiac mascots: glb models with procedural fallback | ✅ |
| character picker per seat (3d snapshot thumbnails, emoji fallback) | ✅ |
| victory cosmic diorama + standings | ✅ |
| vietnamese / english / russian ui | ✅ |
| online rooms (cloudflare worker + durable object) | ⏳ v1.1 backend not in this repo; client scaffolds (`protocol.ts`, `roomEntryRetry.ts`, entry/lobby screens, retry tests) present and disabled behind `ONLINE_ENABLED = false` |

## project structure

```
zodiacludo/
├── index.html
├── vite.config.ts          vite + react + tailwind v4, relative base for static hosting
├── tsconfig.json           strict ts, bundler resolution, .ts/.tsx import extensions
├── public/
│   ├── assets/zodiac/      12 glb mascot models (ty-chuot.glb … hoi-heo.glb)
│   └── …                   favicons, pwa icons, manifest.webmanifest, social-preview.jpg
├── src/
│   ├── main.tsx            react entry
│   ├── App.tsx             screen flow: boot → home → mode → setup/quick play → playing → victory
│   ├── i18n.ts             vi / en / ru strings (typed)
│   ├── shared.ts           zodiac sculpt kit types shared by the 12 mascot modules
│   ├── index.css           tailwind v4 theme, toy animations, safe-area helpers
│   ├── game/               pure engine (no react / three.js imports)
│   │   ├── boardGeometry.ts  15×15 grid, 52-cell ring, seat themes, start/gate/finish coords
│   │   ├── characters.ts     CharacterId, ZODIAC_IDS, defaults, emoji map
│   │   ├── rules.ts          GameState, legalMoves, legalChains, rollDice, applyMove, ranking, invariants
│   │   ├── bot.ts            casual / smart heuristics on top of the same move generator
│   │   ├── protocol.ts       online protocol types (scaffold, inactive behind ONLINE_ENABLED = false)
│   │   ├── roomEntryRetry.ts retry/backoff helpers for online room entry (inactive behind ONLINE_ENABLED = false)
│   │   └── playerProfile.ts  localStorage career stats + last 20 matches
│   ├── scene/               three.js scene layer
│   │   ├── ThreeBoardCanvas.tsx  react ↔ 3d boundary (board, pieces, dice, camera, raycasting)
│   │   ├── clayEarthBootScene.ts interactive boot globe
│   │   ├── boardModel.ts / materials.ts / diceModel.ts
│   │   ├── horseModel.ts         shared toy-horse geometries + HorseMeshHandle
│   │   ├── zodiacModels.ts / zodiacGlbModels.ts / zodiac/shared.ts + builders/
│   │   ├── goatMascotModel.ts    sleepy / nervous goat mascot
│   │   ├── cosmicVictory.ts      boot + victory cosmic lotus diorama
│   │   ├── tapGesture.ts         tap vs orbit-drag / pinch detection
│   │   └── characterAvatarSnapshots.ts off-screen 3d thumbnails for the picker
│   ├── mascots/            12 procedural zodiac sculpt modules (fallback path)
│   ├── components/         BootScreen, ScreenOverlays, PlayingHud, GameModals, SetupScreen,
│   │                       CharacterSelector, DiceTray, HorsePiece, LanguageSwitcher,
│   │                       GameIconPicture, SeatShapeBadge, RulesModal, RecordsModal,
│   │                       ReplayModal, ErrorBoundary
│   │   └── screens/        HomeScreen, ModeScreen, LocalSetupScreen, OnlineEntryScreen, LobbyScreen, roomCode.ts
│   └── utils/sound.ts      webaudio synth sfx (no audio assets, mobile default mute)
├── scripts/                optimize-glbs.mjs, generate-fixtures.mjs, check-bundles.mjs
├── .github/workflows/      ci.yml (lint, tests, fixtures, ssr, build, bundle budget, simulation)
├── tests/                  engine.test.mjs (34), assets.test.mjs (4), pregame.test.mjs (5),
│                           roomEntryRetry.test.mjs (5), standings.test.tsx (4 ssr),
│                           v11.test.mjs (9), fixtures.test.mjs (12 json fixtures),
│                           sim.test.mjs (4 fairness/simulation checks) — 77 checks total
└── docs/                   19 specs + 40 adrs (source of truth for rules & architecture)
```

## rules engine (`src/game/rules.ts`)

pure functions over a json-serialisable `GameState` — no i/o, no `Date.now()`, no `Math.random()`. callers supply `matchId` and `seed`; rolls default to an embedded **pcg32** prng with rejection sampling stored in `state.rng` (or accept an injected `rng` override):

```ts
import { createGame, apply, rollDice, legalMoves, replayGame, assertInvariants } from './game/rules.ts';
import { chooseBotMove } from './game/bot.ts';

let state = createGame({ diceMode: 'one', seats: [...], firstSeat: 0, matchId: 'm1', seed: 's1' });
const rollResult = apply(state, { type: 'roll' }); // pure pcg32 + rejection sampling → { state, events }
state = rollResult.state;
const moves = legalMoves(state);                   // first moves of maximal chains
const moveResult = apply(state, { type: 'move', move: moves[0] });
state = moveResult.state;
assertInvariants(state, { prevSeq: rollResult.state.seq, events: moveResult.events });
// always checks: inv-01..07, inv-08 (control !== 'off'), inv-09 (phase-aware), inv-11 (>= 0), inv-12 (ENDED consistency), inv-13..14
// with context: inv-10 (seq delta), inv-11 (monotonic epoch), inv-12 (single trailing matchended)
```

`rollDice(state, rng?)` and `applyMove(state, move)` remain as convenience wrappers over `apply`. `replayGame(config, commands)` replays a command log to reproduce the exact final state and event sequence.

implemented per `docs/10-game-rules.md` and `docs/11-rules-engine.md`:

- 52-cell single ring, one piece per cell, **no safe cells**, start `0/13/26/39`, gate `51/12/25/38`.
- deploy on 1 or 6 (1 die) / on 1, 6 or doubles (2 dice); deploy consumes the whole roll.
- track movement blocked by any piece; capture sends opponents back to stable.
- must stop exactly on the gate; home lane is entered on a **later roll** only, with targets assigned `6, 5, 4, 3`; no overtaking inside home.
- 1-die: rolling 6 grants an extra roll, three consecutive 6s end the turn without a move.
- 2-dice: `sum` or `split`, global maximality filter (`enumerateSplit`), bonus roll on doubles or a 1–6 pair, max 3 rolls per turn.
- turn cap 2000: at the cap the standings leader wins (pieces home, then progress points; bots are compared too, forfeited humans are not; a tie at the top is a draw — `turnCapWinner`, adr-0041). Ranking groups (humans / bots excluded), progress points, `assertInvariants`.

`MoveOption` carries `seat`, `horseId`, `pieceId`, `kind`, `dieIndices`, `diceValues`, `toZone`, `toProgress`, `kicks`, `finishes` — the shape consumed by the 3d canvas for target discs and highlights.

## 3d layer notes

- pieces are created through `createCharacterPiece(character, seat, horseId, …)`: glb template when loaded → procedural builder from `src/mascots/*` → toy horse fallback. the procedural path previously crashed because `buildZodiacPiece` and `zodiac/shared.ts` were missing; both are now implemented and the 12 builder wrappers live in `src/scene/zodiac/builders/`.
- `horseModel.ts` exposes `HorseSharedGeometries` (one geometry set shared by all 16 pieces) and `HorseMeshHandle` (`setHighlighted`, `updateExpression`, `dispose`), matching the contract `ThreeBoardCanvas` and `clayEarthBootScene` expect.
- `cosmicVictory.ts` powers both the boot backdrop and the victory screen; orbiting mascots reuse the same piece factory.
- avatar thumbnails render off-screen into a 128 px canvas; if webgl is unavailable the picker falls back to emoji badges and the board canvas shows a friendly webgl notice instead of crashing.
- `detectSoftwareWebGL()` in the canvas keeps a low-quality path (no shadows, paced draw) for software renderers.

## assets & docs

- cover & demo gif: `docs/assets/` (`cover.jpg` 1280×720, `demo.gif` 800×450); social preview: `public/social-preview.jpg` (1200×630) for opengraph/twitter cards.
- glb mascots: `public/assets/zodiac/` (12 files, all ≤ 141.6 kB each, ~1.5 MB total, per-seat instancing enabled). see `docs/22-3d-assets.md` and `docs/adr/ADR-0037-glb-mascots-with-procedural-fallback.md`.
- the specs in `docs/` remain the source of truth; the repo ships the local engine + v1.1 commands (`start`, `take_control`, `leave`, `timeout`, sha-256 commit–reveal), 12 canonical json fixtures, dice fairness (`χ² = 5.450` over 10⁶ rolls), 1,000-game simulations, bundle budget checks (`npm run check:bundles`), and `.github/workflows/ci.yml`.
- still pending external/v1.1 infra: online backend (worker + durable object), accounts, server-side persistence, `vitest` coverage thresholds, `playwright` e2e/visual/i18n, `axe-core`, lighthouse ci, `k6` 100-room load tests, and ktx2 conversion for embedded pngs in `mui-de`/`tuat-cho`. local state lives in `localStorage` (`zodiacludo.profile.v1`, `zodiacludo.lang`, `zodiacludo.turnHandoff`, `zodiacludo_muted`).

---

<p align="center">
  <em>made with care by <strong>diaryofagianna</strong>.</em>
</p>
