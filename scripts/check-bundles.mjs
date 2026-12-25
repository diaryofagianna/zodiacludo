import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ASSETS_DIR = path.resolve('dist/assets');
const DIST_DIR = path.resolve('dist');
const SHELL_LIMIT_BYTES = 300 * 1024;
const LAZY_3D_LIMIT_BYTES = 400 * 1024;
// DIA-186: after dropping legacy woff, lazy 3D chunks and converting large icons to webp,
// the install-time precache is ~1.22 MB. Keep headroom up to 1.5 MB (the acceptance ceiling).
const PRECACHE_LIMIT_BYTES = 1.5 * 1024 * 1024;
const LAZY_3D_CHUNK_RE = /^(?:ThreeBoardCanvas|zodiacModels|clayEarthBootScene)-.*\.js$/;

if (!fs.existsSync(ASSETS_DIR)) {
  throw new Error('dist/assets not found. Run `npm run build` before `npm run check:bundles`.');
}

const files = fs.readdirSync(ASSETS_DIR).filter((name) => name.endsWith('.js'));
const allFiles = fs.readdirSync(ASSETS_DIR);
const gzipSize = (fileName) => {
  const raw = fs.readFileSync(path.join(ASSETS_DIR, fileName));
  return zlib.gzipSync(raw, { level: 9 }).length;
};
const rawSize = (fileName) => fs.statSync(path.join(ASSETS_DIR, fileName)).size;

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

// Ngân sách 300/400 kB chỉ tính JS đã gzip. In thêm toàn bộ asset để không ai
// đọc nhầm là tổng tải lần đầu (css + font + ảnh + glb nằm ngoài ngân sách này).
const cssFiles = allFiles.filter((name) => name.endsWith('.css'));
const fontFiles = allFiles.filter((name) => /\.(woff2?|ttf|otf)$/.test(name));
const cssGzip = cssFiles.reduce((sum, name) => sum + gzipSize(name), 0);
const fontBytes = fontFiles.reduce((sum, name) => sum + rawSize(name), 0);
const allBytes = allFiles.reduce((sum, name) => sum + rawSize(name), 0);
console.log(
  `informational (không chặn): css ${fmtKb(cssGzip)} gzip · font ${fmtKb(fontBytes)} trên đĩa · toàn bộ dist/assets ${fmtKb(allBytes)}`
);

assert.ok(
  shellGzip <= SHELL_LIMIT_BYTES,
  `shell bundle exceeded 300 kB gzip: ${fmtKb(shellGzip)}`
);
assert.ok(
  lazy3dGzip <= LAZY_3D_LIMIT_BYTES,
  `lazy 3D bundle exceeded 400 kB gzip: ${fmtKb(lazy3dGzip)}`
);

// --- DIA-186: PWA install-time precache budget and service-worker routes ---------------
const SW_PATH = path.join(DIST_DIR, 'sw.js');
assert.ok(fs.existsSync(SW_PATH), 'dist/sw.js not found. Run `npm run build` before `npm run check:bundles`.');
const swSource = fs.readFileSync(SW_PATH, 'utf8');
const precacheMatch = swSource.match(/precacheAndRoute\(\[(.*?)\],\{\}\)/s);
assert.ok(precacheMatch, 'dist/sw.js must contain a precacheAndRoute([...], {}) manifest');
const precacheUrls = [
  ...new Set([...precacheMatch[1].matchAll(/\{url:"([^"]+)"/g)].map((match) => match[1])),
];
let precacheBytes = 0;
for (const url of precacheUrls) {
  const file = path.join(DIST_DIR, url);
  assert.ok(fs.existsSync(file), `precache manifest points to missing file: ${url}`);
  precacheBytes += fs.statSync(file).size;
}
const precachedWoff = precacheUrls.filter((url) => url.endsWith('.woff'));
const precachedWoff2 = precacheUrls.filter((url) => url.endsWith('.woff2'));
const precachedLazy3d = precacheUrls.filter((url) => LAZY_3D_CHUNK_RE.test(path.basename(url)));
assert.equal(precachedWoff.length, 0, `legacy .woff must not be precached: ${precachedWoff.join(', ')}`);
assert.ok(precachedWoff2.length > 0, 'expected .woff2 fonts to stay in the precache');
assert.equal(
  precachedLazy3d.length,
  0,
  `lazy 3D chunks must stay out of the precache: ${precachedLazy3d.join(', ')}`
);
assert.ok(
  precacheBytes <= PRECACHE_LIMIT_BYTES,
  `PWA precache exceeded 1.50 MB: ${fmtKb(precacheBytes)} (${precacheUrls.length} files)`
);
console.log(
  `pwa precache: ${precacheUrls.length} files, ${fmtKb(precacheBytes)} (limit 1.50 MB) · woff 0 · lazy 3D 0 · woff2 ${precachedWoff2.length}`
);

// The generated SW must cache the lazy 3D chunks at runtime (including GLB URLs carrying ?v=<buildId>).
const routeMatches = [
  ...swSource.matchAll(/registerRoute\(\/(.+?)\/([a-z]*),new [\w$]+\.(\w+)\(\{cacheName:"([^"]+)"/g),
];
const routesByCache = new Map(
  routeMatches.map(([, pattern, flags, handler, cacheName]) => [
    cacheName,
    { regex: new RegExp(pattern, flags), handler },
  ])
);
const lazy3dRoute = routesByCache.get('zodiac-lazy-3d-js');
assert.ok(lazy3dRoute, 'missing runtime cache route zodiac-lazy-3d-js');
assert.equal(lazy3dRoute.handler, 'CacheFirst');
for (const chunk of ['ThreeBoardCanvas-abc123.js', 'zodiacModels-abc123.js', 'clayEarthBootScene-abc123.js']) {
  assert.ok(
    lazy3dRoute.regex.test(`https://example.test/assets/${chunk}`),
    `zodiac-lazy-3d-js route must match ${chunk}`
  );
}
assert.equal(
  lazy3dRoute.regex.test('https://example.test/assets/index-abc123.js'),
  false,
  'zodiac-lazy-3d-js route must not swallow the main shell bundle'
);
const glbRoute = routesByCache.get('zodiac-glb-cache');
assert.ok(glbRoute, 'missing runtime cache route zodiac-glb-cache');
assert.equal(glbRoute.handler, 'CacheFirst');
for (const url of [
  'https://example.test/assets/zodiac/dan-ho.glb',
  'https://example.test/assets/zodiac/dan-ho.glb?v=0d4ff2bd20fe',
]) {
  assert.ok(glbRoute.regex.test(url), `zodiac-glb-cache route must match ${url}`);
}
console.log('ok  - bundle budgets and PWA precache within docs/22 limits');
