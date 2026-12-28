# Contributing to zodiac ludo

Thanks for taking the time to help. This guide covers how to run the project, which gates CI enforces and the few house rules that are easy to miss. By participating you agree to the [Code of Conduct](./CODE_OF_CONDUCT.md). **Security issues do not go in public issues** — follow [SECURITY.md](./SECURITY.md).

## Requirements

- **Node.js 22+** (the test scripts import `.ts` files directly through Node's type stripping) and npm.
- Chromium for the browser gates: `npx playwright install chromium`.
- Optional: a Cloudflare account / `wrangler` for the online Worker, and `k6` for the load script.

## Local setup

```bash
npm ci
npm run dev       # http://localhost:3000
npm run build     # tsc --noEmit && vite build → dist/
npm run preview   # serve the production build on http://127.0.0.1:4173
```

Online E2E needs a local Worker: start `npx wrangler dev --local --port 8787 --var ALLOW_LOCALHOST_ORIGINS:true`, then run `npm run test:e2e:online`.

## Where things live

| path | what it is |
| --- | --- |
| `docs/` | the source of truth (written in Vietnamese): specs, test strategy, decision log, ADRs, [privacy policy](./docs/privacy-policy.md). Start with [`docs/README.md`](./docs/README.md) for the reading order. |
| `src/game/rules.ts` | the pure, deterministic rules engine shared by the browser and the Worker |
| `workers/room/` | Cloudflare Worker + Durable Object: rooms, protocol v2, auth, D1 archive, cron |
| `src/components/`, `src/scene/` | React UI and the three.js layer |
| `tests/` | Node test files (`*.test.mjs`, `standings.test.tsx`), canonical fixtures and the Playwright specs in `tests/e2e/` |
| `scripts/` | gates and evidence generators (traceability, bundle budgets, coverage, perf proxy, …) |
| `.github/workflows/` | CI (`ci.yml`), daily encrypted D1 backup, SLO monitor, Infisical smoke test |

The README is in English; docs, comments and identifiers in code are fine in either language as long as they match the surrounding file.

## Before you open a pull request

`npm run test:all` runs every local gate. To iterate faster, run only what your change touches:

| command | checks |
| --- | --- |
| `npm run lint` | oxlint with zero warnings allowed |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm test` | core rules, assets, pregame, room-entry retry, perf, SLO, bot and assumption checks |
| `npm run test:v11`, `test:proto`, `test:v12`, `test:fixtures`, `test:standings`, `test:pc001` | engine commands, protocol/timers, accounts/scoring/replay, canonical fixtures, SSR standings, pc-001 aggregator |
| `npm run test:coverage` | LCOV gate: `rules.ts` 95/90, `guestId` 80/80, whole Node-testable UI scope 80/80 |
| `npm run test:sec` | origin/CSP/token/chat/rate-limit/flag checks, OIDC secret-sync checks and the `dist/` secret scan — **run `npm run build` first**, it needs a fresh `dist/` |
| `npm run check:bundles`, `npm run check:perf-snapshots` | gzip bundle budgets (docs/22) after a build, and device perf snapshots |
| `npm run check:trace`, `npm run check:trace:audit` | traceability matrix is current, and every test id / placeholder named in the docs exists or is registered |
| `npm run check:adr` | ADR lifecycle: allowed statuses, header schema, docs/60 catalog, supersession links |
| `npm run test:browser` | Playwright gates: smoke, axe AA, i18n layout (5 viewports × 3 languages) |
| `npm run test:sim` | dice fairness, 2,200 bot games, bot decision-latency gate |
| `npm run test:e2e:online` | online room E2E against a local Worker |
| `npm run measure:perf` | informational TTI / contrast / frame-pacing proxy (best-effort, never fails a build) |

CI runs the same gates in `.github/workflows/ci.yml`: `verify` and `simulation` must be green on a PR; pushes to `main` also deploy GitHub Pages (and the Worker when its inputs change).

## House rules the gates enforce

### Deterministic rules engine

`src/game/rules.ts` is pure functions over a JSON-serialisable `GameState`: no I/O, no `Date.now()`, no `Math.random()`. Callers pass `matchId` and `seed`; randomness comes from the embedded pcg32 generator in `state.rng` or from an injected `rng`. Keep the invariants in [`docs/11-rules-engine.md`](./docs/11-rules-engine.md) intact, add canonical fixtures under `tests/fixtures/` when rules change, and update `docs/10`/`docs/11` in the same change.

### Traceability (ids, tags, matrix)

- Every test that backs a requirement carries an id in its title (`test-<layer>-<n>`, e.g. `test-unit-010`, `test-prop-001`, `test-e2e-013`) and tags such as `[req-rule-002][ac-09]`. Requirements live in `docs/01` (AC), `docs/10` (rules), `docs/11` (engine), `docs/40`/`docs/41` (security/ops).
- The matrix in `docs/50-test-strategy.md` is generated: run `npm run gen:trace` after adding or renaming tests; do not hand-edit the generated block.
- `npm run check:trace:audit` fails when a test id mentioned in the README or docs does not exist, or when a planned id (`prop-…`, `unit-…`, `perf-…`, …) is not registered in the docs/50 catalog as `dự kiến:` or `không áp dụng:`.

### ADRs

Decisions that change architecture, protocol or a gate get an ADR: `docs/adr/ADR-00xx-short-slug.md`, registered in [`docs/60-decision-log.md`](./docs/60-decision-log.md). Allowed statuses and supersession links are validated by `npm run check:adr`.

### Translations

Every user-facing string exists in Vietnamese, English and Russian (`src/i18n/locales/{vn,en,ru}.ts`, typed keys in `src/i18n/types.ts`). The i18n browser gate checks the layout in all three languages at five viewport sizes.

### Privacy and personal data

If a change adds or alters personal data (a stored field, cookie, log line, retention period, third-party call), update [`docs/privacy-policy.md`](./docs/privacy-policy.md) in the same commit, together with the affected sections of `docs/33`, `docs/40` and the `docs/41` pre-release checklist.

### Secrets

Never commit tokens, keys or `.env` files. OIDC client secrets live in Infisical and are synced to the Worker by the `deploy-worker` workflow ([`docs/62`](./docs/62-infisical-secrets.md)); CI runs gitleaks and `npm run test:sec` scans the built `dist/` for secrets. Use environment variables or CI variables for anything local.

## Commits and pull requests

- Work on a topic branch (`feat/…`, `fix/…`, `docs/…`) and open a focused PR — one logical change per PR.
- Commit subjects follow `type(scope): summary` with `feat`, `fix`, `docs`, `test` or `chore`, and reference the Linear issue where there is one, e.g. `docs(DIA-187): sync docs and bump version`.
- PR description: what changed, why, and what you ran to verify it; add a screenshot or short clip for UI changes.
- Update the docs in the same PR as the code. Keep tracked evidence in `reports/` consistent (only the whitelisted files in `.gitignore` are committed).
- Do not force-push shared branches or rewrite `main`.

## Bugs, ideas and conduct

- Bug reports and feature ideas: open a GitHub issue (day-to-day work is tracked in Linear with `DIA-…` ids, so an issue may be moved there).
- Security: privately, per [SECURITY.md](./SECURITY.md) — never a public issue.
- Behaviour: see [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md); reports go to diaryofagianna@gmail.com.

## License

By contributing you agree that your contributions are licensed under the [MIT License](./LICENSE).
