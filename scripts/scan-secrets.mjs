import fs from 'node:fs';
import path from 'node:path';

/**
 * Dist secret gate (DIA-170, risk-010, req-sec-001, docs/40).
 *
 * GitHub Pages publishes `dist/` verbatim, and a secret baked into a VITE_* build
 * variable or bundle cannot be revoked by a later Worker deploy. `test:sec` runs
 * after `npm run build` and this script refuses to pass when `dist` is missing or
 * empty — unlike the old early-return in `test-sec-001`, which could silently scan
 * nothing. gitleaks in CI covers the whole source tree; this gate covers the
 * published artifact.
 */

const distDir = path.resolve('dist');
const indexPath = path.join(distDir, 'index.html');
if (!fs.existsSync(distDir) || !fs.existsSync(indexPath)) {
  console.error('FAIL: dist/index.html is missing — run `npm run build` before `npm run test:sec`.');
  process.exit(1);
}

const PATTERNS = [
  ['github-fine-grained-pat', /github_pat_[A-Za-z0-9_]{20,}/],
  ['github-classic-token', /gh[pousr]_[A-Za-z0-9]{30,}/],
  ['openai-api-key', /sk-[A-Za-z0-9]{24,}/],
  ['google-api-key', /AIza[0-9A-Za-z_-]{35}/],
  ['aws-access-key', /AKIA[0-9A-Z]{16}/],
  ['linear-api-key', /lin_api_[A-Za-z0-9]{20,}/],
  ['private-key-pem', /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/],
  ['cloudflare-api-token-literal', /CLOUDFLARE_API_TOKEN\s*[:=]\s*['"]?[A-Za-z0-9_-]{30,}/],
];

const findings = [];
let files = 0;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(js|mjs|cjs|html|css|json|map|webmanifest|txt)$/i.test(entry.name)) {
      files += 1;
      const content = fs.readFileSync(full, 'utf8');
      for (const [rule, re] of PATTERNS) {
        const match = re.exec(content);
        if (match) {
          findings.push(`${rule} in ${path.relative(process.cwd(), full)} (match redacted)`);
        }
      }
    }
  }
}
walk(distDir);

if (findings.length > 0) {
  console.error(`FAIL: secret-like pattern found in dist/ (${findings.length}):`);
  for (const line of findings) console.error(`  - ${line}`);
  process.exit(1);
}
console.log(`ok  - dist secret scan clean (${files} files, ${PATTERNS.length} rules)`);
