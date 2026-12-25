/**
 * Cổng coverage toàn repo UI (DIA-165, req-ops-001).
 *
 * Khác với `node --test --experimental-test-coverage` thuần (chỉ báo cáo file
 * ĐƯỢC NẠP trong test, file chưa nạp biến mất khỏi báo cáo), script này:
 *   1. Liệt kê phạm vi (scope) từ đĩa — mọi file logic client chạy được trong Node.
 *   2. Chạy bộ unit test với LCOV reporter.
 *   3. File trong phạm vi không xuất hiện trong báo cáo bị tính 0% và đánh trượt.
 *   4. Ngưỡng: engine `rules.ts` line ≥ 95% / branch ≥ 90%; `guestId.ts` 80/80
 *      (giữ cổng cũ); toàn phạm vi line ≥ 80% / branch ≥ 80% (trọng số theo số dòng).
 *
 * Phạm vi chấp nhận có ghi rõ (docs/50): lớp React/3D (components, hooks, scene,
 * mascots, App, main, utils/sound) KHÔNG đo ở đây vì cần DOM/WebGL — đã có cổng
 * browser E2E (smoke/axe/i18n/online) trong CI. `deviceTier.ts` và `roomCode.ts`
 * là logic thuần nên vẫn thuộc phạm vi.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = process.cwd();

/** Phạm vi đo: logic client thuần Node. Thêm file mới vào đây khi mở rộng phạm vi. */
const SCOPE_DIRS = ['src/game', 'src/i18n', 'src/i18n/locales', 'src/perf'];
const SCOPE_FILES = [
  'src/i18n.ts',
  'src/shared.ts',
  'src/components/screens/roomCode.ts',
  'src/scene/deviceTier.ts',
];
const INCLUDE_PATTERNS = [
  'src/game/**',
  'src/i18n/**',
  'src/i18n.ts',
  'src/shared.ts',
  'src/perf/**',
  'src/components/screens/roomCode.ts',
  'src/scene/deviceTier.ts',
];
const TEST_FILES = [
  'tests/engine.test.mjs',
  'tests/v11.test.mjs',
  'tests/v12.test.mjs',
  'tests/fixtures.test.mjs',
  'tests/pregame.test.mjs',
  'tests/roomEntryRetry.test.mjs',
  'tests/proto.test.mjs',
  'tests/roomTimers.test.mjs',
  'tests/perf.test.mjs',
  'tests/clientLogic.test.mjs',
];
const ENGINE = { file: 'src/game/rules.ts', lines: 95, branches: 90 };
const GUEST_ID = { file: 'src/game/guestId.ts', lines: 80, branches: 80 };
const TOTAL = { lines: 80, branches: 80 };

function listScope() {
  const files = new Set(SCOPE_FILES);
  for (const dir of SCOPE_DIRS) {
    const abs = path.join(root, dir);
    if (!statSync(abs).isDirectory()) continue;
    for (const entry of readdirSync(abs)) {
      if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) files.add(`${dir}/${entry}`);
    }
  }
  return [...files].sort();
}

/** Đọc LCOV: DA:<line>,<count> và BRDA:<line>,<block>,<branch>,<count|->. */
function parseLcov(text) {
  const byFile = new Map();
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('SF:')) {
      current = { lines: new Map(), branches: [] };
      // Node ghi SF: theo dấu tách của hệ điều hành; scope dựng bằng "/" nên phải chuẩn hoá.
      byFile.set(line.slice(3).trim().split('\\').join('/'), current);
    } else if (!current) {
      continue;
    } else if (line.startsWith('DA:')) {
      const [ln, count] = line.slice(3).split(',');
      current.lines.set(Number(ln), Number(count));
    } else if (line.startsWith('BRDA:')) {
      const count = line.slice(5).split(',')[3];
      current.branches.push(count === '-' ? 0 : Number(count));
    } else if (line === 'end_of_record') {
      current = null;
    }
  }
  return byFile;
}

function pct(hit, total) {
  return total === 0 ? 100 : (hit / total) * 100;
}

const scope = listScope();
const lcovPath = path.join(os.tmpdir(), `zodiac-coverage-${process.pid}.lcov`);
const args = [
  '--test',
  '--experimental-test-coverage',
  '--test-reporter=lcov',
  ...INCLUDE_PATTERNS.map((p) => `--test-coverage-include=${p}`),
  ...TEST_FILES,
];
const child = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
writeFileSync(lcovPath, child.stdout ?? '');
if (child.status !== 0) {
  console.error('Bộ test coverage FAILED (exit ' + child.status + '):');
  console.error((child.stderr ?? '').slice(-4000));
  console.error((child.stdout ?? '').slice(-2000));
  unlinkSync(lcovPath);
  process.exit(1);
}
const report = parseLcov(readFileSync(lcovPath, 'utf8'));
unlinkSync(lcovPath);

const rows = [];
const missing = [];
let sumLf = 0;
let sumLh = 0;
let sumBf = 0;
let sumBh = 0;
for (const file of scope) {
  const entry = report.get(file);
  if (!entry) {
    missing.push(file);
    rows.push({ file, lf: 0, lh: 0, bf: 0, bh: 0, linePct: 0, branchPct: 0 });
    continue;
  }
  const lf = entry.lines.size;
  const lh = [...entry.lines.values()].filter((c) => c > 0).length;
  const bf = entry.branches.length;
  const bh = entry.branches.filter((c) => c > 0).length;
  sumLf += lf;
  sumLh += lh;
  sumBf += bf;
  sumBh += bh;
  rows.push({ file, lf, lh, bf, bh, linePct: pct(lh, lf), branchPct: pct(bh, bf) });
}

rows.sort((a, b) => a.linePct - b.linePct);
console.log('Phạm vi coverage UI (logic thuần Node) — DIA-165:');
console.log('file                                        | line %  | branch % | dòng');
for (const r of rows) {
  console.log(
    `${r.file.padEnd(43)} | ${r.linePct.toFixed(2).padStart(6)} | ${r.branchPct.toFixed(2).padStart(7)} | ${r.lh}/${r.lf}`
  );
}
const totalLine = pct(sumLh, sumLf);
const totalBranch = pct(sumBh, sumBf);
console.log(
  `${'TỔNG PHẠM VI'.padEnd(43)} | ${totalLine.toFixed(2).padStart(6)} | ${totalBranch.toFixed(2).padStart(7)} | ${sumLh}/${sumLf}`
);

const failures = [];
if (missing.length > 0) {
  failures.push(`File trong phạm vi chưa được test nạp (tính 0%): ${missing.join(', ')}`);
}
for (const gate of [ENGINE, GUEST_ID]) {
  const r = rows.find((x) => x.file === gate.file);
  if (!r) {
    failures.push(`Thiếu báo cáo cho ${gate.file}`);
    continue;
  }
  if (r.linePct < gate.lines) failures.push(`${gate.file}: line ${r.linePct.toFixed(2)}% < ${gate.lines}%`);
  if (r.branchPct < gate.branches) failures.push(`${gate.file}: branch ${r.branchPct.toFixed(2)}% < ${gate.branches}%`);
}
if (totalLine < TOTAL.lines) failures.push(`Toàn phạm vi: line ${totalLine.toFixed(2)}% < ${TOTAL.lines}%`);
if (totalBranch < TOTAL.branches) failures.push(`Toàn phạm vi: branch ${totalBranch.toFixed(2)}% < ${TOTAL.branches}%`);

if (failures.length > 0) {
  console.error('\nCOVERAGE GATE FAILED:');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log(
  `\nCOVERAGE GATE PASS: engine ${ENGINE.lines}/${ENGINE.branches}, guestId ${GUEST_ID.lines}/${GUEST_ID.branches}, toàn phạm vi ${TOTAL.lines}/${TOTAL.branches} (line ${totalLine.toFixed(2)}%, branch ${totalBranch.toFixed(2)}%).`
);