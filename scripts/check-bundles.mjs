import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ASSETS_DIR = path.resolve('dist/assets');
const SHELL_LIMIT_BYTES = 300 * 1024;
const LAZY_3D_LIMIT_BYTES = 400 * 1024;

if (!fs.existsSync(ASSETS_DIR)) {
  throw new Error('dist/assets not found. Run `npm run build` before `npm run check:bundles`.');
}

const files = fs.readdirSync(ASSETS_DIR).filter((name) => name.endsWith('.js'));
const gzipSize = (fileName) => {
  const raw = fs.readFileSync(path.join(ASSETS_DIR, fileName));
  return zlib.gzipSync(raw, { level: 9 }).length;
};

const shellFiles = files.filter((name) => /^index-.*\.js$/.test(name));
assert.equal(shellFiles.length, 1, `expected 1 main shell bundle, found: ${shellFiles.join(', ')}`);

const shellGzip = gzipSize(shellFiles[0]);
const lazy3dFiles = files.filter((name) =>
  /^(ThreeBoardCanvas|zodiacModels|clayEarthBootScene)-.*\.js$/.test(name)
);
const lazy3dGzip = lazy3dFiles.reduce((sum, name) => sum + gzipSize(name), 0);

const fmtKb = (bytes) => `${(bytes / 1024).toFixed(2)} kB`;
console.log(`shell bundle (${shellFiles[0]}): ${fmtKb(shellGzip)} gzip (limit 300.00 kB)`);
for (const name of lazy3dFiles) {
  console.log(`  lazy 3D chunk ${name}: ${fmtKb(gzipSize(name))} gzip`);
}
console.log(`lazy 3D total: ${fmtKb(lazy3dGzip)} gzip (limit 400.00 kB)`);

assert.ok(
  shellGzip <= SHELL_LIMIT_BYTES,
  `shell bundle exceeded 300 kB gzip: ${fmtKb(shellGzip)}`
);
assert.ok(
  lazy3dGzip <= LAZY_3D_LIMIT_BYTES,
  `lazy 3D bundle exceeded 400 kB gzip: ${fmtKb(lazy3dGzip)}`
);
console.log('ok  - bundle budgets within docs/22 limits');
