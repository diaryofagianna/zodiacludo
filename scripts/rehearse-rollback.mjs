/**
 * Local rollback rehearsal for docs/41 (req-ops-005) and docs/50 checklist.
 *
 * This rehearses the FRONTEND deploy/rollback mechanics only: it swaps the
 * directory served to a browser from a deliberately broken build back to the
 * known-good build, and checks that client-side state survives the swap.
 * It does NOT touch Cloudflare. Worker rollback (`wrangler rollback`), D1
 * migration rollback and feature-flag toggling still require production
 * access and are reported as not rehearsed.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = path.join(ROOT, 'dist');
const REPORT_DIR = path.join(ROOT, 'reports');
const PORT = 4179;
const ORIGIN = `http://127.0.0.1:${PORT}/`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing — run `npm run build` first.');
  process.exit(1);
}

const scratch = mkdtempSync(path.join(tmpdir(), 'zodiacludo-rollback-'));
const goodDir = path.join(scratch, 'good');
const badDir = path.join(scratch, 'bad');
cpSync(DIST, goodDir, { recursive: true });
cpSync(DIST, badDir, { recursive: true });

const goodHtml = readFileSync(path.join(goodDir, 'index.html'), 'utf8');
writeFileSync(
  path.join(badDir, 'index.html'),
  goodHtml.replace(
    '</head>',
    '  <meta name="deploy-marker" content="bad-build">\n  </head>'
  )
);

let currentDir = goodDir;
let swaps = 0;

const server = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const target = path.resolve(currentDir, relative);
  if (!target.startsWith(currentDir)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  try {
    const body = readFileSync(target);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

const SEED = {
  'zodiacludo.guestId.v1': '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
  'zodiacludo.profile.v1': JSON.stringify({
    displayName: 'rehearsal',
    botDifficulty: 'casual',
    gamesPlayed: 7,
    wins: 3,
    kicks: 2,
    history: [],
  }),
  'zodiacludo.lang': 'vn',
  'zodiacludo.turnHandoff': '1',
  zodiacludo_muted: '1',
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

let browser;
try {
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();

  const startedAt = Date.now();
  await page.goto(ORIGIN, { waitUntil: 'domcontentloaded' });
  await page.evaluate((seed) => {
    for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value);
  }, SEED);
  await page.reload({ waitUntil: 'domcontentloaded' });

  const readState = () =>
    page.evaluate((keys) => ({
      marker: document.querySelector('meta[name="deploy-marker"]')?.getAttribute('content') ?? null,
      storage: Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])),
    }), Object.keys(SEED));

  const baseline = await readState();
  assert(baseline.marker === null, 'known-good build unexpectedly carries the bad-build marker');
  for (const [key, value] of Object.entries(SEED)) {
    assert(baseline.storage[key] === value, `baseline state missing for ${key}`);
  }

  // Simulate a bad frontend deploy, then roll back to the known-good artifact.
  const incidentAt = Date.now();
  currentDir = badDir;
  swaps += 1;
  await page.reload({ waitUntil: 'domcontentloaded' });
  const badDeploy = await readState();
  assert(badDeploy.marker === 'bad-build', 'bad deploy was not served');
  for (const [key, value] of Object.entries(SEED)) {
    assert(badDeploy.storage[key] === value, `state lost during bad deploy for ${key}`);
  }

  currentDir = goodDir;
  swaps += 1;
  await page.reload({ waitUntil: 'domcontentloaded' });
  const recovered = await readState();
  const rollbackVerifiedMs = Date.now() - incidentAt;
  assert(recovered.marker === null, 'rollback did not restore the known-good build');
  for (const [key, value] of Object.entries(SEED)) {
    assert(recovered.storage[key] === value, `state lost during rollback for ${key}`);
  }

  // Client state must live in the browser, not inside the shipped bundle.
  const bundleFiles = [
    ...readFileSync(path.join(goodDir, 'index.html'), 'utf8').matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g),
  ].map((match) => match[1]);
  let bundleLeak = false;
  for (const file of bundleFiles) {
    const asset = path.join(goodDir, file.replace(/^\/+/, ''));
    if (existsSync(asset) && readFileSync(asset, 'utf8').includes(SEED['zodiacludo.guestId.v1'])) {
      bundleLeak = true;
    }
  }
  assert(!bundleLeak, 'a guest id was found baked into a shipped asset');

  const result = {
    rehearsedAt: new Date().toISOString(),
    environment: 'local static server serving dist/ from a swapped directory; Chromium headless',
    scope: 'frontend deploy/rollback only',
    reference: 'docs/41 req-ops-005 and checklist; docs/50 release gate checklist',
    durationMs: Date.now() - startedAt,
    rollbackVerifiedMs,
    swaps,
    checks: {
      knownGoodServed: true,
      badDeployDetected: true,
      rollbackRestoredKnownGood: true,
      clientStateSurvivedBadDeploy: true,
      clientStateSurvivedRollback: true,
      guestIdNotBakedIntoBundle: true,
      underFiveMinutes: rollbackVerifiedMs < 5 * 60 * 1000,
    },
    seededStorageKeys: Object.keys(SEED),
    notRehearsed: [
      {
        scenario: 'worker rollback',
        command: 'wrangler rollback',
        target: '< 2 phut',
        reason: 'no Cloudflare production access in this environment',
      },
      {
        scenario: 'd1 migration rollback',
        command: 'rollback worker, forward-fix in d1',
        target: '< 30 phut',
        reason: 'no Cloudflare production access in this environment',
      },
      {
        scenario: 'feature flag toggle',
        command: 'redeploy worker with online/chat flag',
        target: '< 5 phut',
        reason: 'no Cloudflare production access in this environment',
      },
    ],
    interpretation:
      'A local rehearsal of the frontend mechanics. Passing this does not replace a quarterly production rehearsal in docs/41.',
  };

  mkdirSync(REPORT_DIR, { recursive: true });
  writeFileSync(
    path.join(REPORT_DIR, 'rollback-rehearsal.json'),
    `${JSON.stringify(result, null, 2)}\n`
  );
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
