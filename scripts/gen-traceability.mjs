/**
 * Generate the traceability matrix in docs/50 from tags embedded in test titles.
 * Tags: [req-xxx], [ac-xx], [r-xxx or rule id]. Test id: test-<layer>-<n>.
 * Usage: node scripts/gen-traceability.mjs [--check|--audit]
 *
 * Rules (DIA-178/179/180):
 * - Only rows with a runnable `test-<layer>-<n>` id claim `pass (CI)`. Tagged
 *   declarations without such an id are marked as source tags, not test results.
 * - Rows sharing one test id are merged into a single row (union of tags and
 *   modules), so every test id appears exactly once in the matrix.
 * - Every `req-*` code in the catalog (docs/50 §danh mục test) gets a row;
 *   codes with no tagged test are listed explicitly as `chưa có test`.
 *
 * `--audit` is the opposite direction of `--check`: instead of verifying that the
 * generated block matches the tests, it verifies that every test id claimed by a
 * hand-written table cell or prose line in any repo markdown is backed by a test under
 * `tests/`. `--check` cannot catch a planned id that was never granted, because it only
 * ever renders ids the tests already carry.
 *
 * DIA-187: planned ids written as `dự kiến: <layer>-<n>` (prop-001, unit-010, perf-001,
 * e2e-013, a11y-003, load-005, sec-007) used to be invisible because `test-<layer>-<n>`
 * is the only shape the matrix reads. `--audit` now also collects those placeholders and
 * fails when one is not registered in the `docs/50` catalog (`dự kiến: <id>` or
 * `không áp dụng: <id>` row) or when its real `test-<layer>-<n>` already exists (stale).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const testsDir = path.join(root, 'tests');
const docPath = path.join(root, 'docs', '50-test-strategy.md');
/**
 * Every markdown file carries a plan table or prose line someone can add a claim to, so the
 * audit reads them all rather than a hand-kept list that silently rots. Table rows only
 * contribute their first and last cells (the changelog's first cell is a date), and prose
 * lines count too (`docs/adr` `liên kết:` lines name test ids the same way a cell does);
 * blockquotes are skipped because they narrate ids that were removed.
 */
function listMarkdown(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...listMarkdown(full));
    else if (entry.endsWith('.md')) found.push(full);
  }
  return found.sort();
}
const planDocs = [path.join(root, 'README.md'), ...listMarkdown(path.join(root, 'docs'))];
const startMarker = '<!-- TRACE:START -->';
const endMarker = '<!-- TRACE:END -->';
const checkOnly = process.argv.includes('--check');
const auditOnly = process.argv.includes('--audit');
const testIdRe = /\btest-[a-z0-9]+-\d+\b/g;
// Planned-id placeholders use a layer prefix that is not `test-`; the lookbehind keeps
// `unit-010` from matching inside `test-unit-010`.
const plannedIdRe = /(?<![\w-])(?:prop|unit|perf|e2e|a11y|load|sec)-\d+\b/g;

// The docs/50 catalog is the registry of planned ids: a `dự kiến: <id>` row reserves the
// id until a real test takes it over, and a `không áp dụng: <id>` row records a decision
// not to write an automated test for it (e.g. perf-001 is measured by k6 outside the repo).
const doc = readFileSync(docPath, 'utf8').replace(/\r\n/g, '\n');
const catalogText = doc.slice(doc.indexOf('## danh mục test'), doc.indexOf('## client'));
const catalogRegisteredIds = new Set(
  Array.from(catalogText.matchAll(/\|\s*(?:dự kiến|không áp dụng):\s*([a-z0-9]+-\d+)/g), (m) => m[1])
);

const modulesForFile = {
  'engine.test.mjs': 'src/game/rules.ts',
  'v11.test.mjs': 'src/game/rules.ts',
  'fixtures.test.mjs': 'src/game/rules.ts',
  'pregame.test.mjs': 'src/game/guestId.ts',
  'roomEntryRetry.test.mjs': 'src/game/roomEntryRetry.ts',
  'standings.test.tsx': 'src/components/GameModals.tsx',
  'smoke.spec.ts': 'src/App.tsx',
  'a11y.spec.ts': 'src/App.tsx',
  'i18n.spec.ts': 'src/i18n.ts',
  'assets.test.mjs': 'public/assets/zodiac',
  'sim.test.mjs': 'src/game/bot.ts',
  'proto.test.mjs': 'src/game/protocol.ts',
  'roomTimers.test.mjs': 'workers/room/core.ts',
  'sec.test.mjs': 'workers/room/security.ts',
  'v12.test.mjs': 'workers/room/auth.ts',
  'clientLogic.test.mjs': 'src/game/playerProfile.ts',
  'slo.test.mjs': 'config/slo-alerts.json, scripts/monitor-slo.mjs, workers/room/sloMetrics.ts',
  'online.spec.ts': 'src/hooks/useOnlineRoom.ts',
  'onlinev12.spec.ts': 'src/components/AccountModal.tsx',
};

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else if (/\.(mjs|ts|tsx)$/.test(entry)) files.push(full);
  }
  return files;
}

function union(values, sep = ', ') {
  const merged = Array.from(
    new Set(values.flatMap((v) => (v === '—' ? [] : v.split(sep).map((s) => s.trim()).filter(Boolean))))
  ).sort();
  return merged.length ? merged.join(sep) : '—';
}

const rawRows = [];
const untagged = [];
// Ids as the matrix sees them (inside a test title) versus ids merely mentioned
// somewhere in a test file: an id only in a comment or a console line is real but
// untraceable, so `--audit` reports it separately instead of calling it missing.
const titleIds = new Set();
const mentionedIds = new Set();
for (const file of walk(testsDir)) {
  const text = readFileSync(file, 'utf8');
  for (const id of expandIds(text)) mentionedIds.add(id);
  // Normalize to POSIX separators so the matrix is identical on Windows and CI.
  const relFile = path.relative(root, file).replaceAll('\\', '/');
  // Match test(...) / check(...) titles written with single or double quotes.
  // The lookbehind avoids matching method calls such as `limiter.check(...)`.
  const titleRe = /(?<![\w.])(?:test(?:\.describe)?|check|it)\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
  for (const match of text.matchAll(titleRe)) {
    const title = match[2];
    const testId = title.match(testIdRe)?.[0] ?? '—';
    for (const id of expandIds(title)) titleIds.add(id);
    const tags = Array.from(title.matchAll(/\[(req-[^\]]+|ac-[^\]]+|r-[^\]]+)\]/g), (m) => m[1]);
    const req = tags.filter((t) => t.startsWith('req-')).join(', ') || '—';
    const ac = tags.filter((t) => t.startsWith('ac-')).join(', ') || '—';
    const rule = tags.filter((t) => !t.startsWith('req-') && !t.startsWith('ac-')).join(', ') || '—';
    // A test that spans a whole file (e.g. the v12 bundle) names its module in the title.
    const modMention = title.match(/src\/[\w./-]+\.tsx?|workers\/[\w./-]+\.ts/);
    const moduleName = modMention ? modMention[0].replace(/^.*?\/\/(?=src|workers)/, '') : modulesForFile[path.basename(file)] ?? relFile;
    if (tags.length === 0) {
      untagged.push(`${relFile} :: ${title}`);
      continue;
    }
    rawRows.push({ req, ac, rule, moduleName, testId });
  }
}

/**
 * Expand an id mention into the ids it grants. `tests/proto.test.mjs` covers several
 * planned ids in one check titled `test-proto-002 / 003 / 004`; without the shorthand
 * the trailing ids look unimplemented to the audit while their scenarios do run.
 */
function expandIds(text) {
  const found = [];
  for (const match of text.matchAll(/\btest-([a-z0-9]+)-(\d+)((?:\s*\/\s*\d+)*)/g)) {
    found.push(`test-${match[1]}-${match[2]}`);
    for (const tail of match[3].matchAll(/(\d+)/g)) found.push(`test-${match[1]}-${tail[0].padStart(match[2].length, '0')}`);
  }
  return found;
}

function expandPlannedIds(text) {
  return Array.from(text.matchAll(plannedIdRe), (match) => match[0]);
}

/**
 * Id claims made by hand-written markdown: a table row whose id lives in the claim
 * column — the first cell in docs/50, the last cell in docs/11 — plus any non-empty
 * prose line outside a blockquote (the `liên kết:` lines in docs/adr). Reading only
 * those places keeps the changelog (first cell is a date) and blockquotes (which
 * narrate removed ids) from asserting old ids. Both `test-*` ids and planned
 * placeholders (`prop-001`, `unit-010`, …) are collected.
 */
function plannedIdClaims(file) {
  const rel = path.relative(root, file).replaceAll('\\', '/');
  const claims = [];
  let inGenerated = false;
  const addClaims = (text, at) => {
    for (const id of expandIds(text)) claims.push({ id, kind: 'test', at });
    for (const id of expandPlannedIds(text)) claims.push({ id, kind: 'planned', at });
  };
  readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (line.includes(startMarker)) inGenerated = true;
      const trimmed = line.trim();
      if (!inGenerated && trimmed.startsWith('|')) {
        const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
        for (const cell of new Set([cells[0], cells[cells.length - 1]])) {
          addClaims(cell ?? '', `${rel}:${i + 1}`);
        }
      } else if (!inGenerated && trimmed && !trimmed.startsWith('>')) {
        addClaims(line, `${rel}:${i + 1}`);
      }
      if (line.includes(endMarker)) inGenerated = false;
    });
  return claims;
}

if (auditOnly) {
  const claims = planDocs.flatMap(plannedIdClaims);
  const missing = new Map();
  const untraceable = new Map();
  const stalePlanned = new Map();
  const unregisteredPlanned = new Map();
  const registeredPlanned = new Set();
  for (const claim of claims) {
    if (claim.kind === 'planned') {
      if (titleIds.has(`test-${claim.id}`) || mentionedIds.has(`test-${claim.id}`)) {
        stalePlanned.set(claim.id, [...(stalePlanned.get(claim.id) ?? []), claim.at]);
      } else if (catalogRegisteredIds.has(claim.id)) {
        registeredPlanned.add(claim.id);
      } else {
        unregisteredPlanned.set(claim.id, [...(unregisteredPlanned.get(claim.id) ?? []), claim.at]);
      }
      continue;
    }
    const bucket = mentionedIds.has(claim.id) ? (titleIds.has(claim.id) ? null : untraceable) : missing;
    if (!bucket) continue;
    bucket.set(claim.id, [...(bucket.get(claim.id) ?? []), claim.at]);
  }
  const report = (level, map, detail) => {
    if (!map.size) return;
    console.error(`${level}: ${map.size} planned id(s) ${detail}`);
    for (const [id, at] of [...map].sort((a, b) => a[0].localeCompare(b[0]))) {
      console.error(`  ${id.padEnd(16)} ${at.join(', ')}`);
    }
  };
  report('FAIL', missing, 'appear in no file under tests/');
  report('WARN', untraceable, 'are not carried in a test title, so the matrix cannot trace them');
  report('FAIL', stalePlanned, 'are still marked dự kiến but their test-<layer>-<n> already exists');
  report('FAIL', unregisteredPlanned, 'are dự kiến placeholders not registered in the docs/50 catalog');
  const testClaims = new Set(claims.filter((c) => c.kind === 'test').map((c) => c.id));
  const plannedClaims = new Set(claims.filter((c) => c.kind === 'planned').map((c) => c.id));
  console.log(
    `Traceability audit: ${testClaims.size} claimed test id(s) in repo markdown (${planDocs.length} files), ${testClaims.size - missing.size} backed by a test, ${missing.size} missing; ${plannedClaims.size} planned placeholder(s), ${registeredPlanned.size} registered in docs/50 catalog (dự kiến/không áp dụng), ${stalePlanned.size} stale, ${unregisteredPlanned.size} unregistered.`
  );
  process.exit(missing.size || stalePlanned.size || unregisteredPlanned.size ? 1 : 0);
}

// Merge rows that share a runnable test id (DIA-179: one id, one matrix row).
// Source-only tags (testId === '—') stay separate because they reference different files.
const byId = new Map();
for (const r of rawRows) {
  const key = r.testId === '—' ? `src:${r.moduleName}:${r.req}:${r.ac}:${r.rule}` : r.testId;
  const prev = byId.get(key);
  if (!prev) {
    byId.set(key, { ...r });
  } else {
    prev.req = union([prev.req, r.req]);
    prev.ac = union([prev.ac, r.ac]);
    prev.rule = union([prev.rule, r.rule]);
    prev.moduleName = union([prev.moduleName, r.moduleName]);
  }
}
const rows = Array.from(byId.values());

// Normalize CRLF so `--check` compares the same text on Windows checkouts and Linux CI.
// (`doc` and `catalogText` are read above so `--audit` can use the planned-id registry.)
const catalogReqs = Array.from(new Set(catalogText.match(/\breq-[a-z]+-\d+\b/g) ?? [])).sort();
const coveredReqs = new Set(
  rows.filter((r) => r.testId !== '—').flatMap((r) => r.req.split(', ').filter((s) => s.startsWith('req-')))
);
for (const req of catalogReqs) {
  if (!coveredReqs.has(req)) {
    rows.push({ req, ac: '—', rule: '—', moduleName: '—', testId: '—', status: 'chưa có test' });
  }
}

rows.sort(
  (a, b) =>
    a.testId.localeCompare(b.testId) ||
    a.req.localeCompare(b.req) ||
    (a.status ?? '').localeCompare(b.status ?? '')
);
const lines = [
  '| req | ac | luật | module | test | kết quả |',
  '| --- | --- | --- | --- | --- | --- |',
  ...rows.map((r) => {
    const status = r.status ?? (r.testId === '—' ? 'tag trong mã nguồn (chưa có test)' : 'pass (CI)');
    return `| ${r.req} | ${r.ac} | ${r.rule} | \`${r.moduleName}\` | ${r.testId} | ${status} |`;
  }),
];

const sectionRe = new RegExp(`${startMarker}[\\s\\S]*?${endMarker}`);
if (!sectionRe.test(doc)) {
  console.error(`Missing trace markers in ${path.relative(root, docPath)}`);
  process.exit(2);
}
const updated = doc.replace(sectionRe, `${startMarker}\n${lines.join('\n')}\n${endMarker}`);

if (checkOnly) {
  if (updated !== doc) {
    console.error('Traceability matrix is stale. Run: npm run gen:trace');
    process.exit(1);
  }
  const ids = rows.filter((r) => r.testId !== '—').map((r) => r.testId);
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (duplicates.length) {
    console.error(`Duplicate test ids in matrix: ${Array.from(new Set(duplicates)).join(', ')}`);
    process.exit(1);
  }
  for (const required of ['test-prop-004', 'test-sim-001', 'test-sim-002']) {
    if (!ids.includes(required)) {
      console.error(`Missing simulation/property gate in matrix: ${required}`);
      process.exit(1);
    }
  }
  if (rows.some((r) => r.testId === '—' && (r.status ?? '').includes('pass (CI)'))) {
    console.error('Source-only tag rows must not claim pass (CI)');
    process.exit(1);
  }
  if (untagged.length) {
    console.warn(`Traceability: ${untagged.length} test(s) still lack req/ac/r tags (reported, not blocking).`);
  }
  console.log(`Traceability matrix up to date (${rows.length} rows, ${ids.length} unique test ids, ${catalogReqs.length - coveredReqs.size} catalog reqs without a test).`);
} else {
  writeFileSync(docPath, updated);
  console.log(`Wrote ${rows.length} traceability rows to ${path.relative(root, docPath)}.`);
  if (untagged.length) {
    console.warn(`Warning: ${untagged.length} test(s) lack req/ac/r tags:\n${untagged.join('\n')}`);
  }
}
