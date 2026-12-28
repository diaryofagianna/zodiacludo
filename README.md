<p align="center">
  <img src="./docs/assets/cover.jpg" alt="zodiac ludo — 3d vietnamese zodiac horse race cover" width="100%" />
</p>

<h1 align="center">zodiac ludo</h1>

<p align="center">
  <em>a little horse race, a lot of fun.</em>
</p>

<p align="center">
  <a href="https://diaryofagianna.github.io/zodiacludo/"><img src="./docs/assets/badge-official-demo.svg" alt="official live demo — play now" height="42" /></a>
  <a href="https://zodiac-ludo-worker.diaryofagianna.workers.dev/health"><img src="./docs/assets/badge-multiplayer-server.svg" alt="multiplayer server — online" height="42" /></a>
  <a href="https://github.com/diaryofagianna/zodiacludo/releases/latest"><img src="https://img.shields.io/github/v/release/diaryofagianna/zodiacludo?label=Release&style=for-the-badge&labelColor=555&color=df695b&logo=github&logoColor=white" alt="latest release" height="42"></a>
  <a href="https://github.com/diaryofagianna/zodiacludo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/diaryofagianna/zodiacludo/ci.yml?branch=main&label=CI&style=for-the-badge&labelColor=555&color=5cb184&logo=githubactions&logoColor=white" alt="ci status" height="42"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/diaryofagianna/zodiacludo?label=License&style=for-the-badge&labelColor=555&color=df695b&logo=opensourceinitiative&logoColor=white" alt="license: MIT" height="42"></a>
</p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/quick_start-555?style=for-the-badge&logo=rocket&logoColor=white" alt="quick start" height="42"></a>
  <a href="#what-works-now"><img src="https://img.shields.io/badge/features-555?style=for-the-badge&logo=magic&logoColor=white" alt="features" height="42"></a>
  <a href="https://github.com/diaryofagianna/zodiacludo/releases/tag/v1.2.0"><img src="https://img.shields.io/badge/v1.2.0_release-555?style=for-the-badge&logo=semver&logoColor=white" alt="v1.2.0 release" height="42"></a>
  <a href="./docs/50-test-strategy.md"><img src="https://img.shields.io/badge/test_strategy-555?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="test strategy" height="42"></a>
  <a href="./docs/privacy-policy.md"><img src="https://img.shields.io/badge/privacy_policy-555?style=for-the-badge&logo=readme&logoColor=white" alt="privacy policy" height="42"></a>
</p>

3d ludo-style horse race themed on the 12 vietnamese zodiac animals. built with react 19 + typescript (strict) + vite + three.js + tailwind css (no r3f/drei, gsap, zustand or external i18n library — see adr-0001 and adr-0049), with a pure, deterministic rules engine (`src/game/rules.ts`) shared by the browser and the cloudflare worker that hosts online rooms, and bot turns decided on the main thread (`chooseBotChain`).

**status — v1.2.0 released 2026-12-22**: online rooms, chat/reports, resume token, reconnect and bot seat fill (v1.1), plus linked accounts, leaderboard scoring and participant-gated online replay (v1.2) are deployed on Cloudflare Workers + D1. CI is green on the tagged commit; prod `k6` baseline is 100 rooms at p95 19 ms. Post-v1.2.0 `main` adds onboarding/how-to-play (DIA-17), SLO monitoring workflow (`slo-monitor.yml`), and bot decision-latency + ADR lifecycle gates (`test-sim-003`, `npm run check:adr`). OIDC sign-in secrets live in Infisical (`zodiacludo-worker-deploy`, env `prod`, path `/oidc`, see [docs/62](./docs/62-infisical-secrets.md)) and are synced to the Worker by the `deploy-worker` workflow via `wrangler deploy --secrets-file`: Google sign-in is configured on prod (`/api/auth/config` → `providers: ["google"]`, `signingReady: true`) and covered by a real-browser smoke test (`reports/`), while Apple sign-in is pending an Apple Developer account (no `OIDC_APPLE_*` secrets yet; `/api/auth/start?provider=apple` fails closed with `503`). See [ADR-0042](./docs/adr/ADR-0042-replay-online-deferred-to-v1.2.md) for the replay rollout and [docs/41](./docs/41-operations-delivery.md) for the release checklist.

This repository started as a documentation-first project (19 specs + 51 ADRs in `docs/`, written in vietnamese) and now carries the playable vite app, the Worker/Durable Object backend, CI gates and release evidence.

## demo preview

**official demo:** https://diaryofagianna.github.io/zodiacludo/

<p align="center">
  <img src="./docs/assets/demo.gif" alt="zodiac ludo live gameplay walkthrough" width="800" />
</p>

finish-slot celebration & victory screen:

<p align="center">
  <img src="./docs/assets/finish-slot.gif" alt="zodiac ludo finish-slot celebration and victory screen" width="800" />
</p>

- **client (github pages):** https://diaryofagianna.github.io/zodiacludo/
- **worker health:** https://zodiac-ludo-worker.diaryofagianna.workers.dev/health → `{"ok":true,"protocol":"zodiac-ludo.v2"}`
- **social preview (1200×630):** [`public/social-preview.jpg`](./public/social-preview.jpg) — served at `/social-preview.jpg` for opengraph/twitter link cards and ready to upload under github *settings → social preview*.

## quick start

```bash
npm install
npm run dev             # http://localhost:3000
npm run build           # tsc --noEmit && vite build → dist/
npm run preview         # serve the production build

# gates used by CI (plus nightly/scheduled workflows in .github/workflows/)
npm test                # 96 core rules/assets/pregame/retry/perf/slo/bot/assumption checks (node >= 22)
npm run test:pc001      # 17 pc-001 playtest aggregator checks (fixed thresholds, refuses null ratings)
npm run test:v11        # 9 v1.1 engine/command/commit-reveal tests
npm run test:proto      # 16 protocol checks + 14 seat-hold/timer/alarm checks
npm run test:sec        # 26 origin/CSP/token/chat/rate-limit/flag checks + 5 OIDC secret-sync checks (needs a fresh dist/)
npm run test:v12        # 21 v1.2 auth/account/scoring/replay/board-tap checks (in-memory SQLite D1)
npm run test:fixtures   # 12 canonical json rule fixtures
npm run test:standings  # 9 ssr tests: VictoryModal, online results from matchended, BoardFallback, replay/leaderboard fetch states
npm run test:coverage   # LCOV gate: engine rules.ts 95/90, guestId 80/80, whole Node-testable UI scope 80/80 (unloaded scope files count as 0%; runs clientLogic incl. test-unit-090)
npm run test:sim        # dice fairness (10^6 rolls chi-square) + 2,200 bot games + test-sim-003 decision p95 <= 5 ms gate; writes reports/sim-latest.json (use -- --out <path> to override)
npm run check:trace     # AC/req → test matrix in docs/50 must match test tags
npm run check:trace:audit  # every test id named in repo markdown prose/table edges (README + docs/) must exist in tests/, and every dự kiến placeholder must be registered in the docs/50 catalog (or recorded as không áp dụng)
npm run check:adr       # ADR lifecycle gate: allowed statuses (no open/draft), header schema, docs/60 catalog 1:1, supersession links both ways
npm run check:bundles   # verify docs/22 gzip bundle limits after build
npm run test:all        # every local gate above + 26 browser e2e (playwright)
```

Online E2E needs a local Worker: `npx wrangler dev --local --port 8787 --var ALLOW_LOCALHOST_ORIGINS:true` (loopback origins are trusted only while that flag is on, req-sec-002) then `npm run test:e2e:online` (11 tests: 6 online, 5 v1.2 account/leaderboard). The `k6` load script is `npm run load:online` against a running Worker.

`wrangler.toml` carries no Cloudflare ids: `account_id` and the D1 `database_id` come from the CI variables `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_D1_DATABASE_ID`. Remote commands render a config copy with `npm run wrangler:config -- --out <path>` (then `--config <path>`); local `--local` dev resolves the database by name.

requirements: node 22+ (the test scripts import `.ts` files directly via node's type stripping).

## what works now

| mode | status |
| --- | --- |
| boot screen (interactive clay earth 3d scene + 4 orbiting zodiac mascots) | ✅ |
| home showcase (3d board + sleepy goat stage) | ✅ |
| play vs bot — 2/3/4 seats, `casual` / `smart` bots | ✅ offline, local |
| pass & play — 2–4 humans on one device | ✅ local |
| 1-die / 2-dice variants (sum, split, maximal chains, bonus rolls) | ✅ |
| 12 zodiac mascots: glb models with procedural fallback | ✅ |
| tap-to-move: a horse with one destination moves on the tap, several destinations show target pads to pick from ([ADR-0045](./docs/adr/ADR-0045-tap-horse-single-destination.md)) | ✅ |
| character picker per seat (3d snapshot thumbnails, emoji fallback) | ✅ |
| victory cosmic diorama + standings | ✅ |
| vietnamese / english / russian ui | ✅ |
| online rooms — create/join by 6-char code, resume token, reconnect, server-authoritative turns | ✅ deployed on Worker + Durable Object |
| chat with reports, kill switches for online/chat/leaderboard | ✅ deployed and rehearsed on prod |
| online replay archive (`match_events`, 30 days) | ✅ stored; participant-gated API/UI ✅ v1.2 per ADR-0042 |
| linked accounts, leaderboard scoring, device sync | ✅ v1.2; Google sign-in live on prod (Infisical `/oidc` → `deploy-worker`); Apple pending Apple Developer account; leaderboard points stay gated by anti-farming (≥3 distinct opponents per ISO week, public listing ≥10 games) |

The client build keeps online code compiled in but inactive unless `VITE_ONLINE_ENABLED=1` plus a Worker base URL are supplied at build time (`src/game/onlineConfig.ts`). The published build has online enabled and points at the deployed Worker.

## deployment & operations

| item | value |
| --- | --- |
| client | github pages, deployed from `main` by CI |
| worker + D1 | `wrangler.toml`, `workers/room/index.ts`, D1 `zodiac-ludo` |
| flags | `ONLINE_ENABLED=true`, `CHAT_ENABLED=true`, `LEADERBOARD_ENABLED=true`, `PUBLIC_REPLAY_ENABLED=true` (leaderboard/replay enabled in v1.2.0; replay stays participant-gated) |
| retention cron | `0 3 * * *` — replay 30 d, reports 90 d, pair history 8 w, matches 2 y, auth sessions 30 d, deleted accounts purged after 30 d |
| backups | daily 03:30 UTC D1 export, age-encrypted on the runner and kept as a GitHub Actions artifact for 30 days via `.github/workflows/d1-backup.yml` |
| rollback | worker 4.4 s, `online` flag off/on 24.4 s, D1 time-travel 3.1 s (drilled on prod) |
| runbooks | [`docs/41`](./docs/41-operations-delivery.md) — P1 availability and data-loss procedures with a named owner |

## project structure

```
zodiacludo/
├── index.html
├── vite.config.ts          vite + react + tailwind v4, relative base for static hosting
├── playwright.config.ts    browser gates (online spec excluded)
├── playwright.online.config.ts  online E2E against a local Worker
├── wrangler.toml           worker, Durable Object and D1 bindings, flags, cron
├── tsconfig.json           strict ts, bundler resolution, .ts/.tsx import extensions
├── LICENSE                 MIT
├── CONTRIBUTING.md         local setup, CI gates and PR rules
├── SECURITY.md             private vulnerability reporting and scope
├── CODE_OF_CONDUCT.md      contributor covenant 2.1
├── public/
│   ├── assets/zodiac/      12 glb mascot models (ty-chuot.glb … hoi-heo.glb)
│   └── …                   favicons, pwa icons, manifest.webmanifest, social-preview.jpg
├── workers/room/
│   ├── index.ts            HTTP/WS routes, origin checks, D1 archive, replay endpoint, cron sweep
│   ├── core.ts             RoomCore: room state machine, seq/snapshot, timers, commit–reveal
│   ├── security.ts         token generation/hashing, origin allowlist, redaction, flags
│   └── ../migrations/      0001–0004 D1 schema (initial, auth, auth runtime, guest_link_status)
├── src/
│   ├── main.tsx            react entry
│   ├── App.tsx             screen flow: boot → home → mode → setup/quick play → playing → victory
│   ├── i18n.ts             vi / en / ru strings (typed)
│   ├── shared.ts           zodiac sculpt kit types shared by the 12 mascot modules
│   ├── index.css           tailwind v4 theme, toy animations, safe-area helpers
│   ├── game/               pure engine + client-side online plumbing (no react / three.js imports)
│   │   ├── boardGeometry.ts  15×15 grid, 52-cell ring, seat themes, start/gate/finish coords
│   │   ├── characters.ts     CharacterId, ZODIAC_IDS, defaults, emoji map
│   │   ├── rules.ts          GameState, legalMoves, legalChains, rollDice, applyMove, ranking, invariants
│   │   ├── bot.ts            casual / smart heuristics on top of the same move generator
│   │   ├── protocol.ts       v2 envelope types, seq guards, reconnect helpers
│   │   ├── netClient.ts      WebSocket client with backoff, seq resync and EWMA clock offset
│   │   ├── roomEntryRetry.ts retry/backoff helpers for online room entry
│   │   ├── onlineConfig.ts   build-time online flag and Worker base URL
│   │   └── playerProfile.ts  localStorage career stats + match history/replay
│   ├── hooks/              useGameSession (local) and useOnlineRoom (worker-backed)
│   ├── scene/              three.js scene layer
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
├── scripts/                optimize-glbs.mjs, generate-fixtures.mjs, check-bundles.mjs,
│                           gen-traceability.mjs, rehearse-rollback.mjs, measure-perf.mjs, load/
├── .github/workflows/      ci.yml (lint, node gates, trace, browser e2e, local worker + D1, build,
│                           bundles, sim, pages deploy) and d1-backup.yml (daily age-encrypted export as artifact)
├── reports/                durable release evidence (rollback drills, flag continuity, anonymized migration)
├── tests/                  node gates: engine 43, assets 5, pregame 6, retry 6, perf 15, slo 13,
│                           bot 2, assumptions 6, v11 9, protocol 16 + timers 14, security 26 + oidc 5,
│                           v12 21, fixtures 12, SSR 9, clientLogic 18, pc001 17, sim 4
│                           (= 247 node checks) plus 26 browser e2e (smoke 7, a11y 3, i18n 16)
│                           and 11 online e2e (online 6, onlinev12 5)
└── docs/                   19 specs + 51 adrs + privacy policy (source of truth)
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

- pieces are created through `createCharacterPiece(character, seat, horseId, …)`: glb template when loaded → procedural builder from `src/mascots/*` → toy horse fallback. The procedural path previously crashed because `buildZodiacPiece` and `zodiac/shared.ts` were missing; both are now implemented and the 12 builder wrappers live in `src/scene/zodiac/builders/`.
- `horseModel.ts` exposes `HorseSharedGeometries` (one geometry set shared by all 16 pieces) and `HorseMeshHandle` (`setHighlighted`, `updateExpression`, `dispose`), matching the contract `ThreeBoardCanvas` and `clayEarthBootScene` expect.
- `cosmicVictory.ts` powers both the boot backdrop and the victory screen; orbiting mascots reuse the same piece factory.
- avatar thumbnails render off-screen into a 128 px canvas; if webgl is unavailable the picker falls back to emoji badges and the board canvas shows a friendly webgl notice instead of crashing.
- `detectSoftwareWebGL()` in the canvas keeps a low-quality path (no shadows, paced draw) for software renderers.

## assets & docs

- cover, gifs & badges: `docs/assets/` (`cover.jpg` 1280×720, `demo.gif` 800×450, `finish-slot.gif` 800×450, `badge-official-demo.svg`, `badge-multiplayer-server.svg`) — frames captured from the live 3d app; social preview: `public/social-preview.jpg` (1200×630) for opengraph/twitter cards.
- glb mascots: `public/assets/zodiac/` (12 files, all ≤ 141.6 kB each, ~1.5 MB total, per-seat instancing enabled). see `docs/22-3d-assets.md` and `docs/adr/ADR-0037-glb-mascots-with-procedural-fallback.md`.
- the specs in `docs/` remain the source of truth. the repo ships the local engine + v1.1 commands (`start`, `take_control`, `leave`, `timeout`, sha-256 commit–reveal), 12 canonical json fixtures, dice fairness (`χ² = 5.450` over 10⁶ rolls), 2,200-game simulations with a bot decision-latency p95 ≤ 5 ms gate and JSON report artifact (`simulation` job runs on push to `main`, manual `workflow_dispatch`, and nightly at 03:17 UTC; `verify` and `deploy` skip the nightly schedule), traceability matrix (202 rows, plus an id audit gate and the ADR lifecycle gate `npm run check:adr`), bundle budget checks, and the workflows in `.github/workflows/` (`ci.yml`, `slo-monitor.yml`, `d1-backup.yml`, `infisical-backup-smoke-test.yml`).
- still pending (manual): OIDC provider registration/secrets for Google + Apple. `pc-002` passed on 2026-12-23 (iPhone 17 Pro Max build `e916af6730a9`: 109 draw calls, 59.99 fps ≥ 60; low-end Samsung Galaxy S10+ build `aabe6853075f`: 109 draw calls, 59.88 fps ≥ 30 at quality `cao`), closing `exempt-002` and `risk-002`. Local state lives in `localStorage` (`zodiacludo.profile.v1`, `zodiacludo.guestId.v1`, `zodiacludo_characters`, `zodiacludo.lang`, `zodiacludo.turnHandoff`, `zodiacludo_muted`, `zodiacludo.qualityTier`, `zodiacludo.onboarding.v1`, `zodiacludo.online.resume.v1` keeps only the room code); the online resume token is in the HttpOnly `zl_resume` cookie, access JWTs are memory-only and refresh tokens are httpOnly cookies.
- data handling: see the [privacy policy](./docs/privacy-policy.md) for guest ids, resume tokens, the 30-day event log, age-encrypted 30-day backups and how to request deletion.

## contributing & community

- [CONTRIBUTING.md](./CONTRIBUTING.md) — local setup, the gates CI runs, traceability/ADR rules and PR conventions.
- [SECURITY.md](./SECURITY.md) — report vulnerabilities privately (never in a public issue); scope, expectations and safe harbour.
- [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) — Contributor Covenant 2.1; reports go to diaryofagianna@gmail.com.
- [LICENSE](./LICENSE) — MIT. [privacy policy](./docs/privacy-policy.md) — what data is stored, for how long, and how to delete it.

---

<p align="center">
  <em>made with care by <strong>diaryofagianna</strong>.</em>
</p>
