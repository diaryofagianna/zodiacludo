import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SPEC,
  Pc001Error,
  aggregateDoc,
  csvToResults,
  formatBlock,
  loadJson,
  missingFields,
  parseCsv,
  validateDoc,
} from '../scripts/pc-001-aggregate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SCRIPT = resolve(ROOT, 'scripts/pc-001-aggregate.mjs');
const TEMPLATE = resolve(ROOT, 'docs/playtest-pc-001-template.json');

const tmp = mkdtempSync(join(tmpdir(), 'pc001-'));

function freshDoc() {
  return JSON.parse(JSON.stringify(loadJson(TEMPLATE)));
}

// Build a fully rated document with the given per-participant game labels and overall ratings.
function completeDoc(perParticipant, overalls) {
  const doc = freshDoc();
  doc.deployCommit = 'abc1234def56';
  doc.startedAt = '2026-12-26T09:00:00+07:00';
  doc.finishedAt = '2026-12-27T18:00:00+07:00';
  doc.participants.forEach((p, i) => {
    p.games = [...perParticipant[i]];
    p.overallRating = overalls[i];
  });
  return doc;
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

test('template is structurally valid and starts all-null', () => {
  const doc = freshDoc();
  assert.deepEqual(validateDoc(doc), []);
  assert.equal(missingFields(doc).length, 3 + SPEC.participants * (SPEC.gamesPerParticipant + 1));
  const res = aggregateDoc(doc);
  assert.equal(res.status, 'incomplete');
  assert.ok(res.missing.includes('deployCommit'));
  assert.ok(res.missing.includes('P01.games[1]'));
  assert.ok(res.missing.includes('P10.overallRating'));
});

test('all 30 vua/kho votes -> pass at exactly 60%', () => {
  // P01-P06: all vua/kho (30 votes); P07-P10: all de (20 votes). Overall 6/10.
  const per = [];
  for (let i = 0; i < 10; i++) per.push(i < 6 ? ['vua', 'kho', 'vua', 'kho', 'vua'] : ['de', 'de', 'de', 'de', 'de']);
  const overalls = per.map((_, i) => (i < 6 ? 'vua' : 'de'));
  const res = aggregateDoc(completeDoc(per, overalls));
  assert.equal(res.status, 'complete');
  assert.deepEqual(res.summary.counts, { de: 20, vua: 18, kho: 12 });
  assert.equal(res.summary.shareVuaOrKho, 0.6);
  assert.equal(res.summary.overallVuaOrKho, 6);
  assert.equal(res.summary.passed, true);
  assert.equal(res.overallRefMet, true);
});

test('29 vua/kho votes -> fail at 58%', () => {
  // Deterministic dataset: 29 vua/kho + 21 de.
  const flat = [...Array(29).fill('kho'), ...Array(21).fill('de')];
  const groups = [];
  for (let i = 0; i < 10; i++) groups.push(flat.slice(i * 5, i * 5 + 5));
  const overalls = Array(10).fill('vua');
  const res = aggregateDoc(completeDoc(groups, overalls));
  assert.equal(res.status, 'complete');
  assert.equal(res.summary.counts.kho, 29);
  assert.equal(res.summary.counts.de, 21);
  assert.equal(res.summary.shareVuaOrKho, 0.58);
  assert.equal(res.summary.passed, false);
  assert.equal(res.summary.overallVuaOrKho, 10);
  assert.equal(res.overallRefMet, true); // reference can be met while main threshold fails
});

test('de-only dataset -> fail with zero vua/kho', () => {
  const per = Array.from({ length: 10 }, () => ['de', 'de', 'de', 'de', 'de']);
  const res = aggregateDoc(completeDoc(per, Array(10).fill('de')));
  assert.equal(res.summary.passed, false);
  assert.equal(res.summary.shareVuaOrKho, 0);
  assert.equal(res.overallRefMet, false);
});

test('one null rating keeps the result incomplete and never fabricates a summary', () => {
  const per = Array.from({ length: 10 }, () => ['vua', 'vua', 'vua', 'vua', 'vua']);
  const doc = completeDoc(per, Array(10).fill('vua'));
  doc.participants[4].games[2] = null;
  const res = aggregateDoc(doc);
  assert.equal(res.status, 'incomplete');
  assert.deepEqual(res.missing, ['P05.games[3]']);
});

test('unknown rating label is rejected with its location', () => {
  const per = Array.from({ length: 10 }, () => ['vua', 'vua', 'vua', 'vua', 'vua']);
  const doc = completeDoc(per, Array(10).fill('vua'));
  doc.participants[1].games[0] = 'trung-binh';
  const errors = validateDoc(doc);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /participants\[1\]\.games\[0\]/);
  assert.throws(() => aggregateDoc(doc), (err) => err instanceof Pc001Error && err.code === 'invalid');
});

test('editing the threshold block in place is rejected', () => {
  const per = Array.from({ length: 10 }, () => ['vua', 'vua', 'vua', 'vua', 'vua']);
  const doc = completeDoc(per, Array(10).fill('vua'));
  doc.threshold.minShareVuaOrKho = 0.5;
  doc.threshold.minVotesVuaOrKho = 25;
  const errors = validateDoc(doc);
  assert.equal(errors.length, 2);
  assert.ok(errors.every((e) => /must stay/.test(e)));
});

test('participant ids, game count and setup are enforced', () => {
  const per = Array.from({ length: 10 }, () => ['vua', 'vua', 'vua', 'vua', 'vua']);
  const doc = completeDoc(per, Array(10).fill('vua'));
  doc.participants[0].id = 'P99';
  doc.participants[1].games.pop();
  doc.setup.diceMode = 'one';
  const errors = validateDoc(doc);
  assert.ok(errors.some((e) => /participants\[0\]\.id must be P01/.test(e)));
  assert.ok(errors.some((e) => /participants\[1\]\.games must be an array of 5/.test(e)));
  assert.ok(errors.some((e) => /setup\.diceMode must be "two"/.test(e)));
});

test('finishedAt earlier than startedAt is rejected', () => {
  const per = Array.from({ length: 10 }, () => ['vua', 'vua', 'vua', 'vua', 'vua']);
  const doc = completeDoc(per, Array(10).fill('vua'));
  doc.finishedAt = '2026-12-25T09:00:00+07:00';
  const errors = validateDoc(doc);
  assert.ok(errors.some((e) => /finishedAt must not be earlier/.test(e)));
});

test('CSV parser handles quoted notes with commas', () => {
  const rows = parseCsv('id,g1,g2,g3,g4,g5,overall,note\nP01,de,vua,kho,de,vua,vua,"bot bắt quân nhiều, khó theo"\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][7], 'bot bắt quân nhiều, khó theo');
});

test('CSV with Vietnamese labels maps to de/vua/kho and keeps empty cells null', () => {
  const lines = ['id,g1,g2,g3,g4,g5,overall,note'];
  for (let i = 1; i <= 10; i++) {
    const id = `P${String(i).padStart(2, '0')}`;
    lines.push(`${id},dễ,vừa,khó,dễ,,vừa,`);
  }
  const doc = csvToResults(lines.join('\n'), freshDoc());
  assert.equal(doc.participants[0].games[0], 'de');
  assert.equal(doc.participants[0].games[1], 'vua');
  assert.equal(doc.participants[0].games[2], 'kho');
  assert.equal(doc.participants[0].games[4], null);
  assert.equal(doc.participants[0].overallRating, 'vua');
  assert.equal(doc.participants[0].note, null);
  assert.equal(doc.participants[9].id, 'P10');
  assert.equal(missingFields(doc).length, 3 + 10); // deployCommit, dates, and one null game per participant
});

test('CSV with a bad label is rejected', () => {
  const lines = ['id,g1,g2,g3,g4,g5,overall,note'];
  for (let i = 1; i <= 10; i++) {
    const id = `P${String(i).padStart(2, '0')}`;
    lines.push(`${id},vua,vua,vua,vua,vua,vua,`);
  }
  lines[1] = 'P01,vua,rat-kho,vua,vua,vua,vua,';
  assert.throws(
    () => csvToResults(lines.join('\n'), freshDoc()),
    (err) => err instanceof Pc001Error && /P01 game 2/.test(err.message),
  );
});

test('formatBlock carries verdict, counts, share, overall and json path', () => {
  const per = Array.from({ length: 10 }, () => ['vua', 'vua', 'vua', 'kho', 'kho']);
  const doc = completeDoc(per, Array(10).fill('kho'));
  const res = aggregateDoc(doc);
  const block = formatBlock(doc, res, 'reports/pc-001-results.json');
  assert.match(block, /^> pc-001 · /);
  assert.match(block, /50\/50 = 100\.0%/);
  assert.match(block, /\*\*đạt\*\*/);
  assert.match(block, /`reports\/pc-001-results\.json`/);
});

test('CLI: --init writes an all-null file, aggregating it exits 2 without writing a summary', () => {
  const out = join(tmp, 'results.json');
  execFileSync(process.execPath, [SCRIPT, '--init', out, '--template', TEMPLATE], { encoding: 'utf8' });
  const doc = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(doc.summary.passed, null);
  assert.equal(doc.participants.length, 10);

  let code = 0;
  let stderr = '';
  try {
    execFileSync(process.execPath, [SCRIPT, '--in', out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    code = err.status;
    stderr = String(err.stderr);
  }
  assert.equal(code, 2);
  assert.match(stderr, /INCOMPLETE/);
  assert.match(stderr, /Refusing to compute/);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).summary.passed, null);
});

test('CLI: complete JSON is summarised, written back and prints the docs/41 block', () => {
  const per = Array.from({ length: 10 }, () => ['vua', 'kho', 'vua', 'kho', 'vua']);
  const doc = completeDoc(per, Array(10).fill('vua'));
  const inPath = join(tmp, 'complete.json');
  writeFileSync(inPath, JSON.stringify(doc, null, 2), 'utf8');
  const out = execFileSync(process.execPath, [SCRIPT, '--in', inPath, '--out', inPath, '--block'], { encoding: 'utf8' });
  const written = JSON.parse(readFileSync(inPath, 'utf8'));
  assert.deepEqual(written.summary, { counts: { de: 0, vua: 30, kho: 20 }, shareVuaOrKho: 1, overallVuaOrKho: 10, passed: true });
  assert.match(out, /PASS/);
  assert.match(out, /^> pc-001 · /m);
});

test('CLI: invalid data exits 1 with the validation list', () => {
  const per = Array.from({ length: 10 }, () => ['vua', 'vua', 'vua', 'vua', 'vua']);
  const doc = completeDoc(per, Array(10).fill('vua'));
  doc.threshold.totalVotes = 40;
  const inPath = join(tmp, 'invalid.json');
  writeFileSync(inPath, JSON.stringify(doc, null, 2), 'utf8');
  let code = 0;
  let stderr = '';
  try {
    execFileSync(process.execPath, [SCRIPT, '--in', inPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    code = err.status;
    stderr = String(err.stderr);
  }
  assert.equal(code, 1);
  assert.match(stderr, /INVALID/);
  assert.match(stderr, /threshold\.totalVotes must stay 50/);
});

test('CLI: --from-csv builds a complete result end to end', () => {
  const lines = ['id,g1,g2,g3,g4,g5,overall,note'];
  for (let i = 1; i <= 10; i++) {
    const id = `P${String(i).padStart(2, '0')}`;
    const games = i <= 6 ? 'vừa,khó,vừa,khó,vừa' : 'dễ,dễ,dễ,dễ,dễ';
    const overall = i <= 6 ? 'vừa' : 'dễ';
    lines.push(`${id},${games},${overall},`);
  }
  const csvPath = join(tmp, 'ratings.csv');
  const outPath = join(tmp, 'from-csv.json');
  writeFileSync(csvPath, lines.join('\n'), 'utf8');
  execFileSync(
    process.execPath,
    [
      SCRIPT,
      '--from-csv', csvPath,
      '--out', outPath,
      '--template', TEMPLATE,
      '--deploy-commit', 'abc1234def56',
      '--started-at', '2026-12-26T09:00:00+07:00',
      '--finished-at', '2026-12-27T18:00:00+07:00',
      '--json',
    ],
    { encoding: 'utf8' },
  );
  const written = JSON.parse(readFileSync(outPath, 'utf8'));
  assert.equal(written.summary.passed, true);
  assert.equal(written.summary.shareVuaOrKho, 0.6);
  assert.equal(written.summary.overallVuaOrKho, 6);
  assert.equal(existsSync(outPath), true);
});

console.log(`\n${passed} pc-001 aggregate checks passed`);
