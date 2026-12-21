# Zodiac Ludo

> A little horse race, a lot of fun.

3D ludo-style horse race themed on the 12 Vietnamese zodiac animals. Built with React + TypeScript + Vite + Three.js, with a pure, deterministic rules engine that runs in the browser (and is ready to be shared with a server later).

This repository started as a documentation-first project (19 specs + 40 ADRs in `docs/`, written in Vietnamese) plus a partial dump of scene/UI files. This branch scaffolds the Vite project, restores the missing modules, and wires a playable local app shell.

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # tsc --noEmit && vite build  → dist/
npm run preview    # serve the production build
npm test           # rules engine test suite (Node ≥ 22, built-in TS stripping)
```

Requirements: Node 22+ (the test script imports `.ts` files directly via Node's type stripping).

## What works now

| Mode | Status |
| --- | --- |
| Boot screen (interactive clay Earth 3D scene + 4 orbiting zodiac mascots) | ✅ |
| Home showcase (3D board + sleepy goat stage) | ✅ |
| Play vs Bot — 2/3/4 seats, `casual` / `smart` bots | ✅ offline, local |
| Pass & Play — 2–4 humans on one device | ✅ local |
| 1-die / 2-dice variants (sum, split, maximal chains, bonus rolls) | ✅ |
| 12 zodiac mascots: GLB models with procedural fallback | ✅ |
| Character picker per seat (3D snapshot thumbnails, emoji fallback) | ✅ |
| Victory cosmic diorama + standings | ✅ |
| Vietnamese / English / Russian UI | ✅ |
| Online rooms (Cloudflare Worker + Durable Object) | ⏳ v1.1, not in this repo |

## Project structure

```
zodiacludo/
├── index.html
├── vite.config.ts          Vite + React + Tailwind v4, relative base for static hosting
├── tsconfig.json           strict TS, bundler resolution, .ts/.tsx import extensions
├── public/
│   ├── assets/zodiac/      12 GLB mascot models (ty-chuot.glb … hoi-heo.glb)
│   └── …                   favicons, PWA icons, manifest.webmanifest
├── src/
│   ├── main.tsx            React entry
│   ├── App.tsx             Screen flow: boot → home → mode → setup/quick play → playing → victory
│   ├── i18n.ts             vi / en / ru strings (typed)
│   ├── shared.ts           Zodiac sculpt kit types shared by the 12 mascot modules
│   ├── index.css           Tailwind v4 theme, toy animations, safe-area helpers
│   ├── game/               Pure engine (no React / Three.js imports)
│   │   ├── boardGeometry.ts  15×15 grid, 52-cell ring, seat themes, start/gate/finish coords
│   │   ├── characters.ts     CharacterId, ZODIAC_IDS, defaults, emoji map
│   │   ├── rules.ts          GameState, legalMoves, legalChains, rollDice, applyMove, ranking, invariants
│   │   ├── bot.ts            casual / smart heuristics on top of the same move generator
│   │   └── playerProfile.ts  localStorage career stats + last 20 matches
│   ├── scene/               Three.js scene layer
│   │   ├── ThreeBoardCanvas.tsx  React ↔ 3D boundary (board, pieces, dice, camera, raycasting)
│   │   ├── clayEarthBootScene.ts Interactive boot globe
│   │   ├── boardModel.ts / materials.ts / diceModel.ts
│   │   ├── horseModel.ts         Shared toy-horse geometries + HorseMeshHandle
│   │   ├── zodiacModels.ts / zodiacGlbModels.ts / zodiac/shared.ts + builders/
│   │   ├── goatMascotModel.ts    Sleepy / nervous goat mascot
│   │   ├── cosmicVictory.ts      Boot + victory cosmic lotus diorama
│   │   ├── tapGesture.ts         Tap vs orbit-drag / pinch detection
│   │   └── characterAvatarSnapshots.ts Off-screen 3D thumbnails for the picker
│   ├── mascots/            12 procedural zodiac sculpt modules (fallback path)
│   ├── components/         BootScreen, ScreenOverlays, PlayingHud, GameModals, SetupScreen,
│   │                       CharacterSelector, DiceTray, HorsePiece, LanguageSwitcher,
│   │                       GameIconPicture, SeatShapeBadge, RulesModal, RecordsModal,
│   │                       ReplayModal, ErrorBoundary
│   │   └── screens/        HomeScreen, ModeScreen, LocalSetupScreen, OnlineEntryScreen, LobbyScreen, roomCode.ts
│   └── utils/sound.ts      WebAudio synth SFX (no audio assets, mobile default mute)
├── tests/                  engine.test.mjs, assets.test.mjs, pregame.test.mjs (25 tests)
└── docs/                   19 specs + 40 ADRs (source of truth for rules & architecture)
```

## Rules engine (`src/game/rules.ts`)

Pure functions over a JSON-serialisable `GameState` — no I/O, no `Date.now()`, no `Math.random()`. Callers supply `matchId` and `seed`; rolls default to an embedded **PCG32** PRNG with rejection sampling stored in `state.rng` (or accept an injected `rng` override):

```ts
import { createGame, apply, rollDice, legalMoves, replayGame, assertInvariants } from './game/rules.ts';
import { chooseBotMove } from './game/bot.ts';

let state = createGame({ diceMode: 'one', seats: [...], firstSeat: 0, matchId: 'm1', seed: 's1' });
const rollResult = apply(state, { type: 'roll' }); // pure PCG32 + rejection sampling → { state, events }
state = rollResult.state;
const moves = legalMoves(state);                   // first moves of maximal chains
const moveResult = apply(state, { type: 'move', move: moves[0] });
state = moveResult.state;
assertInvariants(state, { prevSeq: rollResult.state.seq, events: moveResult.events });
// always checks: inv-01..07, inv-08 (control !== 'off'), inv-09 (phase-aware), inv-11 (>= 0), inv-12 (ENDED consistency), inv-13..14
// with context: inv-10 (seq delta), inv-11 (monotonic epoch), inv-12 (single trailing matchended)
```

`rollDice(state, rng?)` and `applyMove(state, move)` remain as convenience wrappers over `apply`. `replayGame(config, commands)` replays a command log to reproduce the exact final state and event sequence.

Implemented per `docs/10-game-rules.md` and `docs/11-rules-engine.md`:

- 52-cell single ring, one piece per cell, **no safe cells**, start `0/13/26/39`, gate `51/12/25/38`.
- Deploy on 1 or 6 (1 die) / on 1, 6 or doubles (2 dice); deploy consumes the whole roll.
- Track movement blocked by any piece; capture sends opponents back to stable.
- Must stop exactly on the gate; home lane is entered on a **later roll** only, with targets assigned `6, 5, 4, 3`; no overtaking inside home.
- 1-die: rolling 6 grants an extra roll, three consecutive 6s end the turn without a move.
- 2-dice: `sum` or `split`, global maximality filter (`enumerateSplit`), bonus roll on doubles or a 1–6 pair, max 3 rolls per turn.
- Turn cap 400, ranking groups (humans / bots excluded), progress points, `assertInvariants`.

`MoveOption` carries `seat`, `horseId`, `pieceId`, `kind`, `dieIndices`, `diceValues`, `toZone`, `toProgress`, `kicks`, `finishes` — the shape consumed by the 3D canvas for target discs and highlights.

## 3D layer notes

- Pieces are created through `createCharacterPiece(character, seat, horseId, …)`: GLB template when loaded → procedural builder from `src/mascots/*` → toy horse fallback. The procedural path previously crashed because `buildZodiacPiece` and `zodiac/shared.ts` were missing; both are now implemented and the 12 builder wrappers live in `src/scene/zodiac/builders/`.
- `horseModel.ts` exposes `HorseSharedGeometries` (one geometry set shared by all 16 pieces) and `HorseMeshHandle` (`setHighlighted`, `updateExpression`, `dispose`), matching the contract `ThreeBoardCanvas` and `clayEarthBootScene` expect.
- `cosmicVictory.ts` powers both the boot backdrop and the victory screen; orbiting mascots reuse the same piece factory.
- Avatar thumbnails render off-screen into a 128 px canvas; if WebGL is unavailable the picker falls back to emoji badges and the board canvas shows a friendly WebGL notice instead of crashing.
- `detectSoftwareWebGL()` in the canvas keeps a low-quality path (no shadows, paced draw) for software renderers.

## Assets & docs

- GLB mascots: `public/assets/zodiac/` (12 files, ~1.9 MB total). See `docs/22-3d-assets.md` and `docs/adr/ADR-0037-glb-mascots-with-procedural-fallback.md`.
- The specs in `docs/` remain the source of truth; this code follows `10`, `11`, `12`, `21`, `22` and the ADRs. `DEBT-005` is now closed; open items still tracked in `docs/61-risks-open-questions.md` (e.g. GLB size budget, instancing, DEBT-003/004/006/007) remain intentionally out of scope for this local build.
- Not implemented: online rooms, accounts, server-side persistence, PWA service worker, i18n for dynamic document titles. Local state lives in `localStorage` (`zodiacludo.profile.v1`, `zodiacludo.lang`, `zodiacludo.turnHandoff`, `co_ca_ngua_muted`).
