/**
 * Generate the traceability matrix in docs/50 from tags embedded in test titles.
 * Tags: [req-xxx], [ac-xx], [r-xxx or rule id]. Test id: test-<layer>-<n>.
 * Usage: node scripts/gen-traceability.mjs [--check]
 *
 * Rules (DIA-178/179/180):
 * - Only rows with a runnable `test-<layer>-<n>` id claim `pass (CI)`. Tagged
 *   declarations without such an id are marked as source tags, not test results.
 * - Rows sharing one test id are merged into a single row (union of tags and
 *   modules), so every test id appears exactly once in the matrix.
 * - Every `req-*` code in the catalog (docs/50 §danh mục test) gets a row;
 *   codes with no tagged test are listed explicitly as `chưa có test`.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const testsDir = path.join(root, 'tests');
const docPath = path.join(root, 'docs', '50-test-strategy.md');
const startMarker = '<!-- TRACE:START -->';
const endMarker = '<!-- TRACE:END -->';
const checkOnly = process.argv.includes('--check');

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
for (const file of walk(testsDir)) {
  const text = readFileSync(file, 'utf8');
  // Normalize to POSIX separators so the matrix is identical on Windows and CI.
  const relFile = path.relative(root, file).replaceAll('\\', '/');
  // Match test(...) / check(...) titles written with single or double quotes.
  // The lookbehind avoids matching method calls such as `limiter.check(...)`.
  const titleRe = /(?<![\w.])(?:test(?:\.describe)?|check|it)\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
  for (const match of text.matchAll(titleRe)) {
    const title = match[2];
    const testId = title.match(/\btest-[a-z0-9]+-\d+\b/)?.[0] ?? '—';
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

const doc = readFileSync(docPath, 'utf8');
const catalogText = doc.slice(doc.indexOf('## danh mục test'), doc.indexOf('## client'));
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
