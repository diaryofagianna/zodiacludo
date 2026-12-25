#!/usr/bin/env node
/**
 * Cổng vòng đời ADR và tính nhất quán siêu dữ liệu thay thế (DIA-139 / docs/60).
 *
 * Quy ước (docs/60 §quy tắc):
 * - Cột 4 `thay thế` trong bảng đầu mỗi file ADR: chiều ADR mới → ADR bị thay thế.
 *   Chỉ ADR `approved` mới thay thế ADR khác; ADR `superseded` để `—` và ghi blockquote.
 * - Cột cuối `thay thế bởi` trong danh mục `docs/60`: chiều ADR cũ → ADR thay thế.
 *   Chỉ dòng `superseded` mới khác `—` và phải link tới ADR thay thế.
 * - `open` chỉ sống ở `docs/61`, không bao giờ là trạng thái của file ADR hay dòng danh mục ADR.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const adrDir = path.join(root, 'docs', 'adr');
const doc60Path = path.join(root, 'docs', '60-decision-log.md');
const ALLOWED_STATUS = new Set(['approved', 'proposed', 'rejected', 'superseded', 'deprecated']);
const REQUIRED_HEADINGS = [
  '## bối cảnh',
  '## quyết định',
  '## phương án đã cân nhắc',
  '## hệ quả',
];

const errors = [];
const fail = (msg) => errors.push(msg);

function cellsOf(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return null;
  const body = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return body.split('|').map((c) => c.trim());
}

function extractLinks(cell) {
  const out = [];
  for (const m of cell.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) out.push(m[1].trim());
  return out;
}

function extractIds(text) {
  return Array.from(new Set(Array.from(text.matchAll(/adr-(\d{4})/gi), (m) => `adr-${m[1]}`))).sort();
}

const files = readdirSync(adrDir)
  .filter((f) => /^ADR-\d{4}-.+\.md$/.test(f))
  .sort();
const byId = new Map();

for (const file of files) {
  const idMatch = file.match(/^ADR-(\d{4})-/);
  const id = `adr-${idMatch[1]}`;
  const full = path.join(adrDir, file);
  const rel = `docs/adr/${file}`;
  const text = readFileSync(full, 'utf8').replace(/\r\n/g, '\n');
  const lines = text.split('\n');

  if (byId.has(id)) {
    fail(`${rel}: trùng mã ${id} với ${byId.get(id).file}`);
    continue;
  }
  if (lines[0].startsWith(`# ADR-${idMatch[1]}`) === false) {
    fail(`${rel}: tiêu đề H1 (${lines[0]}) không khớp số ${idMatch[1]}`);
  }
  const headerCells = cellsOf(lines[2] ?? '');
  if (!headerCells || headerCells.length !== 4 || headerCells[0] !== 'trạng thái' || headerCells[1] !== 'ngày' || headerCells[3] !== 'thay thế') {
    fail(`${rel}: hàng tiêu đề bảng phải là 4 cột | trạng thái | ngày | <người quyết định> | thay thế | (thấy: ${lines[2]})`);
  }
  const row = cellsOf(lines[4] ?? '');
  if (!row || row.length !== 4) {
    fail(`${rel}: không đọc được hàng dữ liệu trạng thái ở dòng 5`);
    continue;
  }
  const [status, date, decider, replaces] = row;
  if (status === 'open' || status === 'draft' || !ALLOWED_STATUS.has(status)) {
    fail(`${rel}: trạng thái "${status}" không hợp lệ cho file ADR (open chỉ ở docs/61; cho phép: ${[...ALLOWED_STATUS].join(', ')})`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    fail(`${rel}: ngày "${date}" không đúng định dạng YYYY-MM-DD`);
  }
  if (!decider || decider.startsWith('(')) {
    fail(`${rel}: người quyết định còn là placeholder ("${decider}")`);
  }
  for (const h of REQUIRED_HEADINGS) {
    if (!lines.some((l) => l.trim() === h)) {
      fail(`${rel}: thiếu mục bắt buộc "${h}"`);
    }
  }
  if (/bị thay thế/i.test(replaces)) {
    fail(`${rel}: cột \`thay thế\` mang chiều ADR mới → ADR cũ; không ghi "bị thay thế bởi" ở cột này (dùng blockquote)`);
  }
  const linkTargets = extractLinks(replaces);
  for (const target of linkTargets) {
    const resolved = path.resolve(adrDir, target.split('#')[0]);
    if (!existsSync(resolved)) {
      fail(`${rel}: link cột \`thay thế\` trỏ tới file không tồn tại: ${target}`);
    }
  }
  const supersedesIds = extractIds(replaces);
  if (replaces !== '—' && supersedesIds.length === 0) {
    fail(`${rel}: cột \`thay thế\` phải là \`—\` hoặc nêu rõ mã adr-NNNN thay thế`);
  }
  if (supersedesIds.length > 0 && status !== 'approved') {
    fail(`${rel}: ADR \`${status}\` không được là ADR mới thay thế ADR khác (\`thay thế\` = ${replaces})`);
  }

  byId.set(id, { id, num: idMatch[1], file, rel, status, date, decider, replaces, supersedesIds });
}

// Danh mục trong docs/60
const doc60 = readFileSync(doc60Path, 'utf8').replace(/\r\n/g, '\n');
const startIdx = doc60.indexOf('## danh mục adr');
const endIdx = doc60.indexOf('## đối chiếu với sổ quyết định nguồn');
if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
  fail('docs/60-decision-log.md: không tìm thấy ranh giới mục "## danh mục adr" → "## đối chiếu với sổ quyết định nguồn"');
}
const catalogSection = doc60.slice(startIdx, endIdx > startIdx ? endIdx : undefined).split('\n');
const catalog = new Map();
for (const line of catalogSection) {
  if (!line.trim().startsWith('|')) continue;
  const cells = cellsOf(line);
  if (!cells || cells.length !== 5) {
    fail(`docs/60 danh mục: hàng phải có 5 cột: ${line}`);
    continue;
  }
  const [idCell, title, status, date, replacedBy] = cells;
  const idMatch = idCell.match(/adr-(\d{4})/i);
  if (!idMatch) {
    if (idCell.toLowerCase() !== 'id' && !/^-+$/.test(idCell.replace(/\s/g, ''))) {
      fail(`docs/60 danh mục: không đọc được mã adr ở ô đầu: ${line}`);
    }
    continue;
  }
  const id = `adr-${idMatch[1].toLowerCase()}`;
  if (catalog.has(id)) fail(`docs/60 danh mục: ${id} xuất hiện nhiều lần`);
  const links = extractLinks(idCell);
  catalog.set(id, { id, idCell, title, status, date, replacedBy, links });
}

// 1:1 giữa file và danh mục
for (const id of byId.keys()) {
  if (!catalog.has(id)) fail(`${id}: có file ADR nhưng thiếu dòng trong danh mục docs/60`);
}
for (const [id, row] of catalog) {
  const entry = byId.get(id);
  if (!entry) {
    fail(`${id}: có trong danh mục docs/60 nhưng không có file docs/adr/ADR-${row.id.slice(4).toUpperCase()}-*.md`);
    continue;
  }
  // Link ở ô mã phải trỏ đúng file trên đĩa
  if (row.links.length !== 1) {
    fail(`${id}: ô mã trong danh mục phải có đúng 1 link markdown tới file ADR (thấy ${row.links.length})`);
  } else {
    const linkFull = path.resolve(path.dirname(doc60Path), row.links[0].split('#')[0]);
    if (!existsSync(linkFull)) {
      fail(`${id}: link danh mục không tồn tại: ${row.links[0]}`);
    } else if (path.basename(linkFull) !== entry.file) {
      fail(`${id}: link danh mục trỏ ${path.basename(linkFull)} nhưng file thực tế là ${entry.file}`);
    }
  }
  if (!ALLOWED_STATUS.has(row.status) || row.status === 'open') {
    fail(`${id}: trạng thái danh mục "${row.status}" không hợp lệ`);
  }
  if (row.status !== entry.status) {
    fail(`${id}: trạng thái file (${entry.status}) lệch danh mục (${row.status})`);
  }
  if (row.date !== entry.date) {
    fail(`${id}: ngày file (${entry.date}) lệch danh mục (${row.date})`);
  }
  // Chiều ADR cũ → ADR thay thế (cột cuối danh mục)
  const replacedByLinks = extractLinks(row.replacedBy);
  if (row.status === 'superseded') {
    if (row.replacedBy === '—' || replacedByLinks.length === 0) {
      fail(`${id}: ADR superseded phải có link markdown ở cột \`thay thế bởi\` trong danh mục (thấy "${row.replacedBy}")`);
    }
    for (const link of replacedByLinks) {
      const linkFull = path.resolve(path.dirname(doc60Path), link.split('#')[0]);
      if (!existsSync(linkFull)) {
        fail(`${id}: link \`thay thế bởi\` không tồn tại: ${link}`);
        continue;
      }
      const targetId = `adr-${path.basename(link).match(/^ADR-(\d{4})-/)[1]}`;
      const replacer = byId.get(targetId);
      if (!replacer) {
        fail(`${id}: \`thay thế bởi\` trỏ tới ${targetId} không có file ADR`);
      } else {
        if (replacer.status !== 'approved') {
          fail(`${id}: bị thay thế bởi ${targetId} đang \`${replacer.status}\` — ADR thay thế phải \`approved\``);
        }
        if (!replacer.supersedesIds.includes(id)) {
          fail(`hai chiều lệch: danh mục ${id} nói bị ${targetId} thay thế, nhưng cột \`thay thế\` của ${replacer.rel} không nêu ${id}`);
        }
      }
    }
  } else if (row.replacedBy !== '—') {
    fail(`${id}: trạng thái \`${row.status}\` phải để \`—\` ở cột \`thay thế bởi\` (thấy "${row.replacedBy}")`);
  }
}

// Chiều ADR mới → ADR bị thay thế (cột 4 file) phải được phản hồi trong danh mục
for (const entry of byId.values()) {
  for (const targetId of entry.supersedesIds) {
    const target = byId.get(targetId);
    if (!target) {
      fail(`${entry.rel}: cột \`thay thế\` nêu ${targetId} nhưng không tồn tại file ADR`);
      continue;
    }
    if (target.status !== 'superseded') {
      fail(`${entry.rel}: nêu thay thế ${targetId}, nhưng trạng thái ${targetId} là \`${target.status}\` (phải \`superseded\`)`);
    }
    const tRow = catalog.get(targetId);
    if (tRow) {
      const targetLinks = extractLinks(tRow.replacedBy);
      const linksBack = targetLinks.some((l) => path.basename(l.split('#')[0]) === entry.file);
      if (!linksBack) {
        fail(`hai chiều lệch: ${entry.rel} nói thay thế ${targetId}, nhưng danh mục \`thay thế bởi\` của ${targetId} ("${tRow.replacedBy}") không link tới ${entry.file}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`ADR lifecycle check FAILED (${errors.length} lỗi):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const supersededCount = Array.from(byId.values()).filter((e) => e.status === 'superseded').length;
console.log(
  `ADR lifecycle check OK: ${byId.size} file ADR ↔ ${catalog.size} dòng danh mục, ${supersededCount} ADR superseded có liên kết hai chiều khớp, 0 lỗi trạng thái/ngày/link.`
);
