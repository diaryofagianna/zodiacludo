#!/usr/bin/env node
/**
 * Diễn tập khôi phục D1 từ bản sao lưu ngoài (DIA-136, docs/33 §sao lưu, docs/41).
 *
 * Quy trình đầy đủ (chế độ remote — diễn tập prod thật):
 *   1. Kiểm tra artifact age (header v1, sha256, kích thước).
 *   2. Giải mã bằng private key được cấp (`age -d -i d1-backup.key`).
 *   3. Tạo D1 scratch MỚI trên cùng tài khoản Cloudflare, nạp dump vào đó.
 *      KHÔNG BAO GIỜ ghi vào D1 production — production chỉ được đọc (SELECT)
 *      để đối chiếu schema/số dòng. Đây là điểm khác biệt với lệnh restore
 *      thật trong runbook (`wrangler d1 execute DB --remote --file=d1.sql`
 *      ghi đè production); diễn tập phải không phá dữ liệu sống.
 *   4. Kiểm chứng: integrity vật lý = ok (D1 chặn PRAGMA integrity_check qua
 *      API nên kiểm trên SQLite đã restore: file local read-only hoặc export
 *      scratch rồi nạp in-memory), đủ bảng, số dòng từng bảng, schema khớp
 *      production (lệch schema/số dòng là thông tin tham khảo vì production
 *      sống có thể thay đổi sau thời điểm export).
 *   5. Đo RTO đầu-cuối (từ lúc bắt đầu tới lúc kiểm chứng xong, mục tiêu 4 giờ).
 *   6. Dọn dẹp: xoá D1 scratch, nghiền (shred) bản plaintext rồi xoá, xoá config tạm.
 *   7. Ghi báo cáo JSON (mặc định reports/restore-rehearsal.json).
 *
 * Chế độ local (--target local): cùng đường ống giải mã → nạp → kiểm chứng →
 * dọn dẹp nhưng nạp vào D1 local của wrangler (--persist-to thư mục tạm), không
 * cần credential Cloudflare. Dùng để tự kiểm chứng đường ống với dump tổng hợp
 * + khoá age dùng một lần; KHÔNG được coi là diễn tập restore prod.
 *
 * Chế độ --check-only: chỉ kiểm tra header/sha256/kích thước artifact, không
 * cần private key, không giải mã.
 *
 * Usage:
 *   node scripts/rehearse-restore.mjs --artifact d1.sql.age --check-only
 *   node scripts/rehearse-restore.mjs --artifact d1.sql.age --key d1-backup.key \
 *     --target remote [--report reports/restore-rehearsal.json] [--run-id 51552254594]
 *   node scripts/rehearse-restore.mjs --artifact synthetic.sql.age --key test.key --target local
 *
 * Remote cần: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID (production,
 * chỉ đọc) và xác thực Cloudflare (CLOUDFLARE_API_TOKEN ngắn hạn hoặc
 * `wrangler login`). Token CI trong Infisical không dùng lại cho thao tác tay
 * (docs/33). age >= 1.4.0 (khoá post-quantum age1pq1...).
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function arg(name, fallback = null) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const artifactPath = arg('--artifact');
const keyPath = arg('--key');
const target = arg('--target', 'remote');
const checkOnly = args.includes('--check-only');
const keepScratch = args.includes('--keep-scratch');
const reportPath = arg('--report', path.join(root, 'reports', 'restore-rehearsal.json'));
const runId = arg('--run-id');

if (!artifactPath) {
  console.error('usage: rehearse-restore.mjs --artifact <d1.sql.age> [--key <d1-backup.key>] [--target remote|local] [--check-only]');
  process.exit(2);
}
if (!checkOnly && !keyPath) {
  console.error('thiếu --key (private key age được cấp); hoặc dùng --check-only để chỉ kiểm tra artifact');
  process.exit(2);
}
if (!checkOnly && !['remote', 'local'].includes(target)) {
  console.error(`--target không hợp lệ: ${target}`);
  process.exit(2);
}

const startedAt = new Date();
const t0 = Date.now();
const phases = [];
function phase(name, fn) {
  const s = Date.now();
  const out = fn();
  phases.push({ phase: name, durationMs: Date.now() - s });
  return out;
}

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: process.env,
    ...opts,
  });
  if (r.status !== 0) {
    // Không in nội dung dump/plaintext ra log — chỉ stderr/stdout của lệnh
    // (wrangler --json in lỗi JSON ra stdout nên phải kèm cả stdout).
    const stderr = (r.stderr || '').slice(0, 1200);
    const stdout = (r.stdout || '').slice(-1200);
    throw new Error(`lệnh thất bại (${cmd} ${cmdArgs.join(' ')}): exit ${r.status}\n${stderr}\n${stdout}`);
  }
  return r.stdout;
}

function sha256File(p) {
  const h = createHash('sha256');
  const fd = fs.openSync(p, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

/** Nghiền file: ghi đè random nhiều lượt rồi mới unlink (best-effort trên SSD/cloud). */
function shredFile(p) {
  if (!fs.existsSync(p)) return;
  const size = fs.statSync(p).size;
  const fd = fs.openSync(p, 'r+');
  try {
    for (let pass = 0; pass < 3; pass++) {
      let off = 0;
      while (off < size) {
        const chunk = randomBytes(Math.min(1024 * 1024, size - off));
        fs.writeSync(fd, chunk, 0, chunk.length, off);
        off += chunk.length;
      }
      fs.fsyncSync(fd);
    }
  } finally {
    fs.closeSync(fd);
  }
  fs.unlinkSync(p);
}

// ---- 1. Kiểm tra artifact (không cần key) ----
const artifactAbs = path.resolve(artifactPath);
const artifactBytes = fs.statSync(artifactAbs).size;
const header = Buffer.alloc(4096);
const hfd = fs.openSync(artifactAbs, 'r');
const hlen = fs.readSync(hfd, header, 0, header.length, 0);
fs.closeSync(hfd);
const headerText = header.subarray(0, hlen).toString('utf8');
const headerLines = headerText.split('\n');
if (headerLines[0].trim() !== 'age-encryption.org/v1') {
  console.error('artifact không phải age v1 (header sai)');
  process.exit(1);
}
const stanzas = headerLines.filter((l) => l.startsWith('-> ')).map((l) => l.split(' ')[1]);
const artifactSha256 = phase('sha256', () => sha256File(artifactAbs));
const artifactInfo = {
  path: artifactAbs,
  bytes: artifactBytes,
  sha256: artifactSha256,
  ageHeader: headerLines[0].trim(),
  stanzas,
  sourceRunId: runId,
};
console.log(`artifact: ${artifactBytes} bytes, sha256 ${artifactSha256}`);
console.log(`age header: ${headerLines[0].trim()}, stanzas: ${stanzas.join(', ')}`);

if (checkOnly) {
  console.log('check-only: KHÔNG giải mã (cần private key được cấp cho bước tiếp theo).');
  console.log(JSON.stringify({ mode: 'check-only', checkedAt: startedAt.toISOString(), artifact: artifactInfo }, null, 2));
  process.exit(0);
}

// ---- Thư mục tạm riêng tư cho plaintext/config ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zodiac-restore-drill-'));
fs.chmodSync(tmp, 0o700);
const plainPath = path.join(tmp, 'd1.sql');
const scratchConfigPath = path.join(tmp, 'wrangler.scratch.toml');
const prodConfigPath = path.join(tmp, 'wrangler.prod-readonly.toml');
const localPersist = path.join(tmp, 'local-d1');
let scratchName = null;
let scratchId = null;
let plaintextShredded = false;
let scratchDeleted = false;
const cleanupErrors = [];

function renderConfig(outPath, databaseId) {
  run(process.execPath, [path.join(root, 'scripts', 'render-wrangler-config.mjs'), '--out', outPath], {
    env: { ...process.env, CLOUDFLARE_D1_DATABASE_ID: databaseId },
  });
}

/** Truy vấn D1 qua wrangler, trả về rows của câu lệnh đầu tiên. */
function d1Query(rows0, { remote, config, persist }) {
  const cmdArgs = ['wrangler', 'd1', 'execute', 'DB', '--json', '--command', rows0];
  if (remote) cmdArgs.push('--remote', '--config', config);
  else cmdArgs.push('--local', '--persist-to', persist);
  const out = run('npx', cmdArgs);
  // wrangler --json in mảng kết quả ra stdout; khi lỗi có thể in object
  // {"error":{...}} và vẫn exit 0 — phải xử lý cả hai dạng.
  const trimmed = out.trim();
  const start = trimmed.search(/[[{]/);
  if (start < 0) throw new Error('wrangler không trả JSON hợp lệ');
  const parsed = JSON.parse(trimmed.slice(start));
  if (!Array.isArray(parsed)) {
    if (parsed?.error) throw new Error(`D1: ${parsed.error.text ?? JSON.stringify(parsed.error)}`);
    throw new Error(`wrangler JSON không phải mảng kết quả: ${trimmed.slice(0, 300)}`);
  }
  if (!parsed[0]?.success) throw new Error(`truy vấn D1 thất bại: ${JSON.stringify(parsed[0]?.error ?? parsed[0])}`);
  return parsed[0].results ?? [];
}

function listTables(q) {
  return q("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((r) => r.name);
}

/**
 * D1 chặn `PRAGMA integrity_check` qua API (SQLITE_AUTH — authorizer của D1
 * chỉ cho một số PRAGMA). Kiểm integrity vật lý bằng cách đọc chính SQLite
 * đã restore: chế độ local mở file persisted (read-only); chế độ remote export
 * scratch D1 rồi nạp vào SQLite in-memory. Đây là bước kiểm PHỤ sau khi đã
 * restore thật qua wrangler d1 execute, không thay thế đường restore.
 */
function integrityCheck({ persist, remote, config, tmpDir }) {
  const py = [
    'import sqlite3, sys',
    'mode, path = sys.argv[1], sys.argv[2]',
    "if mode == 'file':",
    "    con = sqlite3.connect('file:' + path + '?mode=ro', uri=True)",
    'else:',
    "    con = sqlite3.connect(':memory:')",
    "    con.executescript(open(path, encoding='utf-8').read())",
    "print(con.execute('PRAGMA integrity_check').fetchone()[0])",
  ].join('\n');
  let sqlPath;
  let mode;
  if (remote) {
    sqlPath = path.join(tmpDir, 'verify-roundtrip.sql');
    run('npx', ['wrangler', 'd1', 'export', 'DB', '--remote', '--config', config, '--output', sqlPath, '-y']);
    mode = 'script';
  } else {
    const d1Dir = path.join(persist, 'v3', 'd1');
    const found = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.sqlite') && e.name !== 'metadata.sqlite') found.push(p);
      }
    };
    walk(d1Dir);
    if (found.length !== 1) throw new Error(`cần đúng 1 file SQLite D1 local, thấy ${found.length}`);
    sqlPath = found[0];
    mode = 'file';
  }
  const out = run('python3', ['-c', py, mode, sqlPath]).trim();
  if (remote) shredFile(sqlPath); // bản round-trip cũng là plaintext — nghiền ngay sau kiểm
  return { ok: out === 'ok', raw: out, method: remote ? 'd1-export-roundtrip-sqlite' : 'persisted-file-readonly' };
}
function rowCounts(q, tables) {
  if (tables.length === 0) return {};
  // D1 giới hạn số nhánh compound SELECT ("too many terms in compound SELECT")
  // nên đếm theo lô nhỏ thay vì một UNION ALL lớn.
  const out = {};
  const CHUNK = 5;
  for (let i = 0; i < tables.length; i += CHUNK) {
    const batch = tables.slice(i, i + CHUNK);
    const sql = batch.map((t) => `SELECT '${t}' AS t, COUNT(*) AS n FROM "${t}"`).join(' UNION ALL ');
    for (const r of q(sql)) out[r.t] = r.n;
  }
  return out;
}
function schemaFingerprint(q) {
  return q("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
}

const report = {
  mode: target,
  startedAt: startedAt.toISOString(),
  artifact: artifactInfo,
  note:
    target === 'local'
      ? 'Tự kiểm chứng đường ống với D1 local (KHÔNG phải diễn tập restore prod).'
      : 'Diễn tập restore prod: nạp vào D1 scratch, production chỉ đọc đối chiếu, không ghi đè production.',
};

try {
  // ---- 2. Giải mã ----
  phase('decrypt', () => {
    const ageVersion = run('age', ['--version']).trim();
    report.ageVersion = ageVersion;
    run('age', ['-d', '-i', path.resolve(keyPath), '-o', plainPath, artifactAbs]);
    if (!fs.existsSync(plainPath) || fs.statSync(plainPath).size === 0) throw new Error('giải mã không tạo ra plaintext');
    fs.chmodSync(plainPath, 0o600);
    console.log(`giải mã OK (age ${ageVersion}), plaintext ${fs.statSync(plainPath).size} bytes (không in nội dung)`);
  });

  // ---- 3. Nạp dump ----
  let q; // hàm truy vấn đích restore
  let qProd = null; // hàm truy vấn production (chỉ đọc)
  if (target === 'remote') {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    const prodId = process.env.CLOUDFLARE_D1_DATABASE_ID?.trim();
    if (!accountId || !prodId) throw new Error('thiếu CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_D1_DATABASE_ID (production, chỉ đọc)');
    renderConfig(prodConfigPath, prodId);
    // Preflight: production đọc được trước khi tạo scratch.
    phase('prod-preflight', () => {
      qProd = (sql) => d1Query(sql, { remote: true, config: prodConfigPath });
      qProd('SELECT 1 AS ok');
    });
    scratchName = `zodiac-restore-drill-${startedAt.toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
    phase('create-scratch', () => {
      const out = run('npx', ['wrangler', 'd1', 'create', scratchName]);
      const m = out.match(/database_id\s*=\s*"([0-9a-f-]{36})"/i);
      if (!m) throw new Error(`không parse được database_id từ output wrangler d1 create:\n${out.slice(0, 800)}`);
      scratchId = m[1];
      if (scratchId === prodId) throw new Error('NGUY HIỂM: scratch trùng id production — dừng ngay');
      renderConfig(scratchConfigPath, scratchId);
      console.log(`scratch D1: ${scratchName} (${scratchId})`);
    });
    phase('load-restore', () => {
      run('npx', ['wrangler', 'd1', 'execute', 'DB', '--remote', '--config', scratchConfigPath, '--file', plainPath, '-y']);
    });
    q = (sql) => d1Query(sql, { remote: true, config: scratchConfigPath });
    report.scratch = { name: scratchName, id: scratchId };
  } else {
    phase('load-restore', () => {
      run('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', localPersist, '--file', plainPath]);
    });
    q = (sql) => d1Query(sql, { remote: false, persist: localPersist });
  }

  // ---- 4. Kiểm chứng ----
  const verification = phase('verify', () => {
    const integrity = integrityCheck(
      target === 'remote'
        ? { remote: true, config: scratchConfigPath, tmpDir: tmp }
        : { remote: false, persist: localPersist },
    );
    const tables = listTables(q);
    const counts = rowCounts(q, tables);
    const schema = schemaFingerprint(q);
    const v = { integrityOk: integrity.ok, integrity, tableCount: tables.length, tables, rowCounts: counts, schema };
    if (!integrity.ok) throw new Error(`integrity_check không ok: ${JSON.stringify(integrity)}`);
    if (tables.length === 0) throw new Error('restore không có bảng nào');
    if (qProd) {
      const prodTables = listTables(qProd);
      const prodCounts = rowCounts(qProd, prodTables);
      const prodSchema = schemaFingerprint(qProd);
      const norm = (rows) => JSON.stringify(rows.map((r) => ({ name: r.name, sql: (r.sql ?? '').replace(/\s+/g, ' ').trim() })));
      v.prod = { tableCount: prodTables.length, rowCounts: prodCounts, schemaMatch: norm(prodSchema) === norm(schema) };
      v.rowCountDeltas = {};
      for (const t of new Set([...tables, ...prodTables])) {
        const a = counts[t] ?? 0;
        const b = prodCounts[t] ?? 0;
        if (a !== b) v.rowCountDeltas[t] = { restored: a, prod: b, delta: b - a };
      }
      // Lệch schema/số dòng so với production sống là tham khảo (production có thể
      // thay đổi sau thời điểm export); chỉ integrity + đủ bảng là điều kiện cứng.
    }
    return v;
  });
  report.verification = verification;

  // ---- 5. RTO đầu-cuối ----
  const verifiedAt = new Date();
  report.verifiedAt = verifiedAt.toISOString();
  report.rtoMs = verifiedAt.getTime() - t0;
  report.rtoTargetMs = 4 * 60 * 60 * 1000;
  report.rtoWithinTarget = report.rtoMs <= report.rtoTargetMs;
  report.phases = phases;
  report.result = 'pass';
  console.log(`kiểm chứng OK: integrity=ok, ${verification.tableCount} bảng, RTO đầu-cuối ${(report.rtoMs / 1000).toFixed(1)} s`);
} catch (err) {
  report.result = 'fail';
  report.error = String(err.message ?? err).slice(0, 2000);
  report.phases = phases;
  console.error(`DIỄN TẬP THẤT BẠI: ${report.error}`);
  process.exitCode = 1;
} finally {
  // ---- 6. Dọn dẹp: luôn xoá scratch + nghiền plaintext ----
  if (scratchId && !keepScratch) {
    try {
      run('npx', ['wrangler', 'd1', 'delete', scratchName, '-y']);
      scratchDeleted = true;
      console.log(`đã xoá scratch D1 ${scratchName}`);
    } catch (err) {
      cleanupErrors.push(`xoá scratch thất bại: ${String(err.message).slice(0, 300)}`);
    }
  }
  try {
    shredFile(plainPath);
    plaintextShredded = !fs.existsSync(plainPath);
    console.log('đã nghiền + xoá bản plaintext');
  } catch (err) {
    cleanupErrors.push(`nghiền plaintext thất bại: ${String(err.message).slice(0, 300)}`);
  }
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch {
    cleanupErrors.push('xoá thư mục tạm thất bại');
  }
  report.cleanup = { scratchDeleted: scratchId ? scratchDeleted : 'n/a (local)', plaintextShredded, errors: cleanupErrors };
  if (cleanupErrors.length > 0) process.exitCode = 1;
  // ---- 7. Báo cáo ----
  fs.mkdirSync(path.dirname(path.resolve(reportPath)), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(`báo cáo: ${reportPath}`);
}