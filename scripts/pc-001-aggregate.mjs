#!/usr/bin/env node
// pc-001 aggregator for the "smart bot difficulty" playtest (DIA-154).
//
// The protocol (docs/playtest-pc-001.md, docs/41-operations-delivery.md):
//   10 external participants x 5 games = 50 ratings on the de | vua | kho scale.
//   Pass threshold: >= 30 of 50 votes (>= 60%) are vua or kho.
//   Secondary (sample-bias) reference: >= 6 of 10 overallRating are vua or kho.
//
// This tool never invents ratings. While any required field is null it exits
// with code 2 and refuses to produce a summary.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RATINGS = Object.freeze(['de', 'vua', 'kho']);
export const LABELS = Object.freeze({
  de: 'de',
  'dễ': 'de',
  vua: 'vua',
  'vừa': 'vua',
  kho: 'kho',
  'khó': 'kho',
});

export const SPEC = Object.freeze({
  checkId: 'pc-001',
  seats: 2,
  humanSeat: 0,
  botLevel: 'smart',
  diceMode: 'two',
  participants: 10,
  gamesPerParticipant: 5,
  totalVotes: 50,
  minVotesVuaOrKho: 30,
  minShareVuaOrKho: 0.6,
  overallRefMin: 6,
});

export const PARTICIPANT_IDS = Object.freeze(
  Array.from({ length: SPEC.participants }, (_, i) => `P${String(i + 1).padStart(2, '0')}`),
);

export const CSV_HEADER = Object.freeze(['id', 'g1', 'g2', 'g3', 'g4', 'g5', 'overall', 'note']);

export class Pc001Error extends Error {
  constructor(code, message, details = []) {
    super(message);
    this.name = 'Pc001Error';
    this.code = code; // 'invalid' | 'incomplete' | 'usage' | 'io'
    this.details = details;
  }
}

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const KIT_ROOT = resolve(SCRIPT_DIR, '..');

function defaultTemplatePath() {
  const candidates = [
    resolve(process.cwd(), 'docs/playtest-pc-001-template.json'),
    resolve(KIT_ROOT, 'docs/playtest-pc-001-template.json'),
  ];
  for (const p of candidates) if (existsSync(p)) return p;
  return candidates[0];
}

function isPlainObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isIsoDate(v) {
  return typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Date.parse(v));
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

export function loadJson(path) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (err) {
    throw new Pc001Error('io', `Cannot read ${path}: ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Pc001Error('invalid', `${path} is not valid JSON: ${err.message}`);
  }
}

export function initTemplate(outPath, templatePath = defaultTemplatePath()) {
  const doc = loadJson(templatePath);
  const errors = validateDoc(doc);
  if (errors.length > 0) {
    throw new Pc001Error('invalid', 'Template does not match the pc-001 spec', errors);
  }
  writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return doc;
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export function normalizeRating(raw, where) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') {
    throw new Pc001Error('invalid', `${where}: rating must be a string, got ${typeof raw}`);
  }
  const key = raw.trim().toLowerCase();
  if (key === '') return null;
  const code = LABELS[key];
  if (!code) {
    throw new Pc001Error('invalid', `${where}: "${raw}" is not one of de | vua | kho (dễ | vừa | khó)`);
  }
  return code;
}

export function csvToResults(csvText, templateDoc) {
  const rows = parseCsv(csvText);
  if (rows.length === 0) throw new Pc001Error('invalid', 'CSV is empty');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  if (header.length !== CSV_HEADER.length || header.some((h, i) => h !== CSV_HEADER[i])) {
    throw new Pc001Error(
      'invalid',
      `CSV header must be exactly: ${CSV_HEADER.join(',')} (got: ${rows[0].join(',')})`,
    );
  }
  const data = rows.slice(1);
  if (data.length !== SPEC.participants) {
    throw new Pc001Error('invalid', `CSV must have exactly ${SPEC.participants} participant rows, got ${data.length}`);
  }
  const doc = JSON.parse(JSON.stringify(templateDoc));
  doc.participants = data.map((cols, i) => {
    const id = (cols[0] ?? '').trim();
    const expectedId = PARTICIPANT_IDS[i];
    if (id !== expectedId) {
      throw new Pc001Error('invalid', `CSV row ${i + 2}: id must be ${expectedId}, got "${id}"`);
    }
    const games = [1, 2, 3, 4, 5].map((g) => normalizeRating(cols[g] ?? '', `${id} game ${g}`));
    const overallRating = normalizeRating(cols[6] ?? '', `${id} overallRating`);
    const noteRaw = (cols[7] ?? '').trim();
    const note = noteRaw === '' ? null : noteRaw;
    return { id, games, overallRating, note };
  });
  return doc;
}

export function validateDoc(doc) {
  const errors = [];
  const push = (msg) => errors.push(msg);
  if (!isPlainObject(doc)) return ['root must be a JSON object'];

  if (doc.checkId !== SPEC.checkId) push(`checkId must be "${SPEC.checkId}", got ${JSON.stringify(doc.checkId)}`);

  const setup = doc.setup;
  if (!isPlainObject(setup)) {
    push('setup must be an object');
  } else {
    if (setup.seats !== SPEC.seats) push(`setup.seats must be ${SPEC.seats}`);
    if (setup.humanSeat !== SPEC.humanSeat) push(`setup.humanSeat must be ${SPEC.humanSeat}`);
    if (setup.botLevel !== SPEC.botLevel) push(`setup.botLevel must be "${SPEC.botLevel}"`);
    if (setup.diceMode !== SPEC.diceMode) push(`setup.diceMode must be "${SPEC.diceMode}"`);
    if (setup.gamesPerParticipant !== SPEC.gamesPerParticipant) {
      push(`setup.gamesPerParticipant must be ${SPEC.gamesPerParticipant}`);
    }
    if (setup.participants !== SPEC.participants) push(`setup.participants must be ${SPEC.participants}`);
    if (!Array.isArray(setup.ratingScale) || setup.ratingScale.join(',') !== RATINGS.join(',')) {
      push(`setup.ratingScale must be [${RATINGS.join(', ')}]`);
    }
  }

  const threshold = doc.threshold;
  if (!isPlainObject(threshold)) {
    push('threshold must be an object');
  } else {
    if (threshold.minShareVuaOrKho !== SPEC.minShareVuaOrKho) {
      push(`threshold.minShareVuaOrKho must stay ${SPEC.minShareVuaOrKho} (thresholds must not be edited in place)`);
    }
    if (threshold.minVotesVuaOrKho !== SPEC.minVotesVuaOrKho) {
      push(`threshold.minVotesVuaOrKho must stay ${SPEC.minVotesVuaOrKho} (thresholds must not be edited in place)`);
    }
    if (threshold.totalVotes !== SPEC.totalVotes) {
      push(`threshold.totalVotes must stay ${SPEC.totalVotes} (thresholds must not be edited in place)`);
    }
  }

  if (doc.deployCommit !== null && (typeof doc.deployCommit !== 'string' || doc.deployCommit.trim() === '')) {
    push('deployCommit must be null or a non-empty string');
  }
  if (doc.startedAt !== null && !isIsoDate(doc.startedAt)) push('startedAt must be null or an ISO date string');
  if (doc.finishedAt !== null && !isIsoDate(doc.finishedAt)) push('finishedAt must be null or an ISO date string');
  if (isIsoDate(doc.startedAt) && isIsoDate(doc.finishedAt) && Date.parse(doc.finishedAt) < Date.parse(doc.startedAt)) {
    push('finishedAt must not be earlier than startedAt');
  }

  if (!Array.isArray(doc.participants)) {
    push('participants must be an array');
    return errors;
  }
  if (doc.participants.length !== SPEC.participants) {
    push(`participants must contain exactly ${SPEC.participants} entries, got ${doc.participants.length}`);
  }
  doc.participants.forEach((p, i) => {
    const where = `participants[${i}]`;
    const expectedId = PARTICIPANT_IDS[i];
    if (!isPlainObject(p)) {
      push(`${where} must be an object`);
      return;
    }
    if (p.id !== expectedId) push(`${where}.id must be ${expectedId}, got ${JSON.stringify(p.id)}`);
    if (!Array.isArray(p.games) || p.games.length !== SPEC.gamesPerParticipant) {
      push(`${where}.games must be an array of ${SPEC.gamesPerParticipant} entries`);
    } else {
      p.games.forEach((g, j) => {
        if (g === null) return;
        if (!RATINGS.includes(g)) {
          push(`${where}.games[${j}] must be null or one of ${RATINGS.join(' | ')}, got ${JSON.stringify(g)}`);
        }
      });
    }
    if (p.overallRating !== null && !RATINGS.includes(p.overallRating)) {
      push(`${where}.overallRating must be null or one of ${RATINGS.join(' | ')}, got ${JSON.stringify(p.overallRating)}`);
    }
    if (p.note !== null && typeof p.note !== 'string') push(`${where}.note must be null or a string`);
  });

  return errors;
}

export function missingFields(doc) {
  const missing = [];
  if (doc.deployCommit === null) missing.push('deployCommit');
  if (doc.startedAt === null) missing.push('startedAt');
  if (doc.finishedAt === null) missing.push('finishedAt');
  for (const p of doc.participants) {
    p.games.forEach((g, j) => {
      if (g === null) missing.push(`${p.id}.games[${j + 1}]`);
    });
    if (p.overallRating === null) missing.push(`${p.id}.overallRating`);
  }
  return missing;
}

export function aggregateDoc(doc) {
  const errors = validateDoc(doc);
  if (errors.length > 0) throw new Pc001Error('invalid', 'Results file failed validation', errors);

  const missing = missingFields(doc);
  if (missing.length > 0) {
    return { status: 'incomplete', missing };
  }

  const counts = { de: 0, vua: 0, kho: 0 };
  for (const p of doc.participants) {
    for (const g of p.games) counts[g] += 1;
  }
  const total = counts.de + counts.vua + counts.kho;
  const vuaOrKho = counts.vua + counts.kho;
  const share = round4(vuaOrKho / total);
  const overallVuaOrKho = doc.participants.filter((p) => p.overallRating === 'vua' || p.overallRating === 'kho').length;
  const passed = vuaOrKho >= SPEC.minVotesVuaOrKho && share >= SPEC.minShareVuaOrKho;

  return {
    status: 'complete',
    summary: {
      counts,
      shareVuaOrKho: share,
      overallVuaOrKho,
      passed,
    },
    overallRefMet: overallVuaOrKho >= SPEC.overallRefMin,
    vuaOrKhoVotes: vuaOrKho,
    totalVotes: total,
  };
}

export function formatBlock(doc, result, jsonPath = 'reports/pc-001-results.json') {
  const { summary } = result;
  const pct = (summary.shareVuaOrKho * 100).toFixed(1);
  const verdict = summary.passed ? 'đạt' : 'không đạt';
  return (
    `> pc-001 · ${doc.startedAt} → ${doc.finishedAt} · deploy \`${doc.deployCommit}\`: ` +
    `${summary.counts.de} dễ / ${summary.counts.vua} vừa / ${summary.counts.kho} khó trên ${result.totalVotes} ván; ` +
    `vừa + khó = ${result.vuaOrKhoVotes}/${result.totalVotes} = ${pct}% ` +
    `(${summary.passed ? '≥' : '<'} 60%, cần ≥ 30/50) → **${verdict}**; ` +
    `đánh giá chung vừa/khó = ${summary.overallVuaOrKho}/10 (tham chiếu ≥ 6/10: ${result.overallRefMet ? 'đạt' : 'chưa đạt'}). ` +
    `JSON: \`${jsonPath}\`.`
  );
}

function parseArgs(argv) {
  const opts = { in: null, out: null, init: null, fromCsv: null, template: null, block: false, check: false, json: false, deployCommit: null, startedAt: null, finishedAt: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Pc001Error('usage', `${a} needs a value`);
      return argv[++i];
    };
    if (a === '--in') opts.in = next();
    else if (a === '--out') opts.out = next();
    else if (a === '--init') opts.init = next();
    else if (a === '--from-csv') opts.fromCsv = next();
    else if (a === '--template') opts.template = next();
    else if (a === '--deploy-commit') opts.deployCommit = next();
    else if (a === '--started-at') opts.startedAt = next();
    else if (a === '--finished-at') opts.finishedAt = next();
    else if (a === '--block') opts.block = true;
    else if (a === '--check') opts.check = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Pc001Error('usage', `Unknown argument: ${a}`);
  }
  return opts;
}

const HELP = `pc-001 playtest aggregator (DIA-154)

Usage:
  node scripts/pc-001-aggregate.mjs --init <results.json> [--template <template.json>]
      Copy the all-null template to <results.json>. No ratings are created.

  node scripts/pc-001-aggregate.mjs --in <results.json> [--out <results.json>] [--block] [--json] [--check]
      Validate, compute summary, and (with --out) write it back.
      Exit 0: complete and valid.  Exit 2: some required fields are still null (no summary written).
      Exit 1: invalid data.  Exit 3: usage / IO error.

  node scripts/pc-001-aggregate.mjs --from-csv <ratings.csv> [--out <results.json>] [--template <template.json>]
      [--deploy-commit <sha>] [--started-at <iso>] [--finished-at <iso>] [--block]
      Convert a ratings sheet (header: ${CSV_HEADER.join(',')}) to the results JSON.
      Labels de|vua|kho or Vietnamese dễ|vừa|khó are accepted; empty cells stay null.
      deployCommit / startedAt / finishedAt stay null unless passed on the command line.

Thresholds are fixed by docs/41: >= 30/50 (>= 60%) vua+kho votes to pass; overallRating >= 6/10 is reported
as a sample-bias reference only. This tool refuses to run if the threshold block was edited.
`;

function runCli() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  const templatePath = opts.template ? resolve(opts.template) : defaultTemplatePath();

  if (opts.init) {
    const doc = initTemplate(resolve(opts.init), templatePath);
    process.stdout.write(`Created ${opts.init} from ${templatePath} (all ratings null; ${SPEC.participants} participants x ${SPEC.gamesPerParticipant} games).\n`);
    process.stdout.write(`Missing before a summary can be computed: ${missingFields(doc).length} fields.\n`);
    return 0;
  }

  let doc;
  let sourcePath;
  if (opts.fromCsv) {
    const csvPath = resolve(opts.fromCsv);
    let csvText;
    try {
      csvText = readFileSync(csvPath, 'utf8');
    } catch (err) {
      throw new Pc001Error('io', `Cannot read ${csvPath}: ${err.message}`);
    }
    doc = csvToResults(csvText, loadJson(templatePath));
    if (opts.deployCommit !== null) doc.deployCommit = opts.deployCommit;
    if (opts.startedAt !== null) doc.startedAt = opts.startedAt;
    if (opts.finishedAt !== null) doc.finishedAt = opts.finishedAt;
    sourcePath = csvPath;
  } else if (opts.in) {
    sourcePath = resolve(opts.in);
    doc = loadJson(sourcePath);
  } else {
    throw new Pc001Error('usage', 'Nothing to do: pass --init, --in or --from-csv (see --help)');
  }

  const result = aggregateDoc(doc);

  if (result.status === 'incomplete') {
    const shown = result.missing.slice(0, 15).join(', ');
    const more = result.missing.length > 15 ? ` ... and ${result.missing.length - 15} more` : '';
    process.stderr.write(
      `INCOMPLETE: ${result.missing.length} required field(s) are still null (${shown}${more}).\n` +
        'Refusing to compute or write a summary. Collect real ratings first; do not invent values.\n',
    );
    return 2;
  }

  doc.summary = result.summary;
  const { summary } = result;

  if (opts.out) {
    writeFileSync(resolve(opts.out), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  }

  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ summary, overallRefMet: result.overallRefMet }, null, 2)}\n`);
  } else {
    process.stdout.write(`Source: ${sourcePath}\n`);
    process.stdout.write(`Votes: de=${summary.counts.de} vua=${summary.counts.vua} kho=${summary.counts.kho} (total ${result.totalVotes})\n`);
    process.stdout.write(`vua+kho: ${result.vuaOrKhoVotes}/${result.totalVotes} = ${(summary.shareVuaOrKho * 100).toFixed(1)}% (threshold >= 60%, i.e. >= 30/50) -> ${summary.passed ? 'PASS' : 'FAIL'}\n`);
    process.stdout.write(`overallRating vua/kho: ${summary.overallVuaOrKho}/10 (reference >= 6/10: ${result.overallRefMet ? 'met' : 'not met'}; not a substitute for the main threshold)\n`);
    if (opts.out) process.stdout.write(`Wrote ${opts.out}\n`);
  }
  if (opts.block) process.stdout.write(`${formatBlock(doc, result)}\n`);
  return 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    process.exitCode = runCli();
  } catch (err) {
    if (err instanceof Pc001Error) {
      process.stderr.write(`${err.code.toUpperCase()}: ${err.message}\n`);
      for (const d of err.details) process.stderr.write(`  - ${d}\n`);
      process.exitCode = err.code === 'invalid' ? 1 : 3;
    } else {
      throw err;
    }
  }
}
