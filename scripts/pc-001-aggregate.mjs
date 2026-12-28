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

function isRatingOrNull(v) {
  return v === null || RATINGS.includes(v);
}

function isBlankString(v) {
  return typeof v !== 'string' || v.trim() === '';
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

function csvHeaderMatches(header) {
  return header.length === CSV_HEADER.length && header.every((h, i) => h === CSV_HEADER[i]);
}

function csvRowToParticipant(cols, i) {
  const id = (cols[0] ?? '').trim();
  const expectedId = PARTICIPANT_IDS[i];
  if (id !== expectedId) {
    throw new Pc001Error('invalid', `CSV row ${i + 2}: id must be ${expectedId}, got "${id}"`);
  }
  const games = [1, 2, 3, 4, 5].map((g) => normalizeRating(cols[g] ?? '', `${id} game ${g}`));
  const overallRating = normalizeRating(cols[6] ?? '', `${id} overallRating`);
  const noteRaw = (cols[7] ?? '').trim();
  return { id, games, overallRating, note: noteRaw === '' ? null : noteRaw };
}

export function csvToResults(csvText, templateDoc) {
  const rows = parseCsv(csvText);
  if (rows.length === 0) throw new Pc001Error('invalid', 'CSV is empty');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  if (!csvHeaderMatches(header)) {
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
  doc.participants = data.map((cols, i) => csvRowToParticipant(cols, i));
  return doc;
}

function validateSetup(setup, push) {
  if (!isPlainObject(setup)) {
    push('setup must be an object');
    return;
  }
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

function validateThreshold(threshold, push) {
  if (!isPlainObject(threshold)) {
    push('threshold must be an object');
    return;
  }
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

function hasReversedDates(doc) {
  if (!isIsoDate(doc.startedAt) || !isIsoDate(doc.finishedAt)) return false;
  return Date.parse(doc.finishedAt) < Date.parse(doc.startedAt);
}

function validateMeta(doc, push) {
  if (doc.deployCommit !== null && isBlankString(doc.deployCommit)) {
    push('deployCommit must be null or a non-empty string');
  }
  if (doc.startedAt !== null && !isIsoDate(doc.startedAt)) push('startedAt must be null or an ISO date string');
  if (doc.finishedAt !== null && !isIsoDate(doc.finishedAt)) push('finishedAt must be null or an ISO date string');
  if (hasReversedDates(doc)) push('finishedAt must not be earlier than startedAt');
}

function validateGames(participant, where, push) {
  const games = participant.games;
  if (!Array.isArray(games) || games.length !== SPEC.gamesPerParticipant) {
    push(`${where}.games must be an array of ${SPEC.gamesPerParticipant} entries`);
    return;
  }
  games.forEach((g, j) => {
    if (!isRatingOrNull(g)) {
      push(`${where}.games[${j}] must be null or one of ${RATINGS.join(' | ')}, got ${JSON.stringify(g)}`);
    }
  });
}

function validateParticipant(participant, i, push) {
  const where = `participants[${i}]`;
  const expectedId = PARTICIPANT_IDS[i];
  if (!isPlainObject(participant)) {
    push(`${where} must be an object`);
    return;
  }
  if (participant.id !== expectedId) push(`${where}.id must be ${expectedId}, got ${JSON.stringify(participant.id)}`);
  validateGames(participant, where, push);
  if (!isRatingOrNull(participant.overallRating)) {
    push(`${where}.overallRating must be null or one of ${RATINGS.join(' | ')}, got ${JSON.stringify(participant.overallRating)}`);
  }
  if (participant.note !== null && typeof participant.note !== 'string') {
    push(`${where}.note must be null or a string`);
  }
}

function validateParticipants(participants, push) {
  if (!Array.isArray(participants)) {
    push('participants must be an array');
    return;
  }
  if (participants.length !== SPEC.participants) {
    push(`participants must contain exactly ${SPEC.participants} entries, got ${participants.length}`);
  }
  participants.forEach((participant, i) => validateParticipant(participant, i, push));
}

export function validateDoc(doc) {
  if (!isPlainObject(doc)) return ['root must be a JSON object'];
  const errors = [];
  const push = (msg) => errors.push(msg);
  if (doc.checkId !== SPEC.checkId) push(`checkId must be "${SPEC.checkId}", got ${JSON.stringify(doc.checkId)}`);
  validateSetup(doc.setup, push);
  validateThreshold(doc.threshold, push);
  validateMeta(doc, push);
  validateParticipants(doc.participants, push);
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

function countRatings(participants) {
  const counts = { de: 0, vua: 0, kho: 0 };
  for (const p of participants) {
    for (const g of p.games) counts[g] += 1;
  }
  return counts;
}

export function aggregateDoc(doc) {
  const errors = validateDoc(doc);
  if (errors.length > 0) throw new Pc001Error('invalid', 'Results file failed validation', errors);

  const missing = missingFields(doc);
  if (missing.length > 0) {
    return { status: 'incomplete', missing };
  }

  const counts = countRatings(doc.participants);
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

const VALUE_OPTS = Object.freeze({
  '--in': 'in',
  '--out': 'out',
  '--init': 'init',
  '--from-csv': 'fromCsv',
  '--template': 'template',
  '--deploy-commit': 'deployCommit',
  '--started-at': 'startedAt',
  '--finished-at': 'finishedAt',
});

const FLAG_OPTS = Object.freeze({
  '--block': 'block',
  '--check': 'check',
  '--json': 'json',
  '--help': 'help',
  '-h': 'help',
});

function parseArgs(argv) {
  const opts = { in: null, out: null, init: null, fromCsv: null, template: null, deployCommit: null, startedAt: null, finishedAt: null, block: false, check: false, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const key = VALUE_OPTS[a];
    if (key) {
      if (i + 1 >= argv.length) throw new Pc001Error('usage', `${a} needs a value`);
      opts[key] = argv[++i];
    } else if (FLAG_OPTS[a]) {
      opts[FLAG_OPTS[a]] = true;
    } else {
      throw new Pc001Error('usage', `Unknown argument: ${a}`);
    }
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

function cmdInit(initPath, templatePath) {
  const doc = initTemplate(resolve(initPath), templatePath);
  process.stdout.write(`Created ${initPath} from ${templatePath} (all ratings null; ${SPEC.participants} participants x ${SPEC.gamesPerParticipant} games).\n`);
  process.stdout.write(`Missing before a summary can be computed: ${missingFields(doc).length} fields.\n`);
  return 0;
}

function buildDocFromCsv(opts, templatePath) {
  const csvPath = resolve(opts.fromCsv);
  let csvText;
  try {
    csvText = readFileSync(csvPath, 'utf8');
  } catch (err) {
    throw new Pc001Error('io', `Cannot read ${csvPath}: ${err.message}`);
  }
  const doc = csvToResults(csvText, loadJson(templatePath));
  if (opts.deployCommit !== null) doc.deployCommit = opts.deployCommit;
  if (opts.startedAt !== null) doc.startedAt = opts.startedAt;
  if (opts.finishedAt !== null) doc.finishedAt = opts.finishedAt;
  return { doc, sourcePath: csvPath };
}

function loadInputDoc(opts, templatePath) {
  if (opts.fromCsv) return buildDocFromCsv(opts, templatePath);
  if (opts.in) return { doc: loadJson(resolve(opts.in)), sourcePath: resolve(opts.in) };
  throw new Pc001Error('usage', 'Nothing to do: pass --init, --in or --from-csv (see --help)');
}

function reportIncomplete(missing) {
  const shown = missing.slice(0, 15).join(', ');
  const more = missing.length > 15 ? ` ... and ${missing.length - 15} more` : '';
  process.stderr.write(
    `INCOMPLETE: ${missing.length} required field(s) are still null (${shown}${more}).\n` +
      'Refusing to compute or write a summary. Collect real ratings first; do not invent values.\n',
  );
  return 2;
}

function printSummary(result, sourcePath, outPath) {
  const { summary } = result;
  const pct = (summary.shareVuaOrKho * 100).toFixed(1);
  process.stdout.write(`Source: ${sourcePath}\n`);
  process.stdout.write(`Votes: de=${summary.counts.de} vua=${summary.counts.vua} kho=${summary.counts.kho} (total ${result.totalVotes})\n`);
  process.stdout.write(`vua+kho: ${result.vuaOrKhoVotes}/${result.totalVotes} = ${pct}% (threshold >= 60%, i.e. >= 30/50) -> ${summary.passed ? 'PASS' : 'FAIL'}\n`);
  process.stdout.write(`overallRating vua/kho: ${summary.overallVuaOrKho}/10 (reference >= 6/10: ${result.overallRefMet ? 'met' : 'not met'}; not a substitute for the main threshold)\n`);
  if (outPath) process.stdout.write(`Wrote ${outPath}\n`);
}

function finalizeResult(opts, doc, result, sourcePath) {
  doc.summary = result.summary;
  if (opts.out) writeFileSync(resolve(opts.out), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ summary: result.summary, overallRefMet: result.overallRefMet }, null, 2)}\n`);
  } else {
    printSummary(result, sourcePath, opts.out);
  }
  if (opts.block) process.stdout.write(`${formatBlock(doc, result)}\n`);
}

function runCli() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  const templatePath = opts.template ? resolve(opts.template) : defaultTemplatePath();
  if (opts.init) return cmdInit(opts.init, templatePath);

  const { doc, sourcePath } = loadInputDoc(opts, templatePath);
  const result = aggregateDoc(doc);
  if (result.status === 'incomplete') return reportIncomplete(result.missing);

  finalizeResult(opts, doc, result, sourcePath);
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
