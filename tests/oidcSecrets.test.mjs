import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OIDC_SECRET_NAMES,
  collectOidcSecrets,
  writeOidcSecretsFile,
} from '../scripts/worker-oidc-secrets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scriptPath = path.join(root, 'scripts', 'worker-oidc-secrets.mjs');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'oidc-secrets-'));
}

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('OIDC_')) delete env[key];
  }
  return { ...env, ...extra };
}

function runCli(args, env) {
  return spawnSync(process.execPath, [scriptPath, ...args], { env, encoding: 'utf8' });
}

const googleId = 'test-google-client-id.apps.googleusercontent.com';
const googleSecret = 'test-google-client-secret-value';

check('test-sec-042 [DIA-182]: Google OIDC secrets require both id and secret and ignore non-allowlisted env keys', () => {
  const ok = collectOidcSecrets({
    OIDC_GOOGLE_CLIENT_ID: googleId,
    OIDC_GOOGLE_CLIENT_SECRET: googleSecret,
    OIDC_UNRELATED_KEY: 'ignored',
    OIDC_APPLE_SOMETHING_ELSE: 'ignored',
    CLOUDFLARE_API_TOKEN: 'ignored',
  });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.secrets, {
    OIDC_GOOGLE_CLIENT_ID: googleId,
    OIDC_GOOGLE_CLIENT_SECRET: googleSecret,
  });

  const onlyId = collectOidcSecrets({ OIDC_GOOGLE_CLIENT_ID: googleId });
  assert.equal(onlyId.errors.length, 1);
  assert.match(onlyId.errors[0], /OIDC_GOOGLE_CLIENT_ID and OIDC_GOOGLE_CLIENT_SECRET/);
  assert.deepEqual(onlyId.secrets, {}, 'invalid env must not yield a partial payload');

  const onlySecret = collectOidcSecrets({ OIDC_GOOGLE_CLIENT_SECRET: googleSecret });
  assert.equal(onlySecret.errors.length, 1);
  assert.deepEqual(onlySecret.secrets, {});

  const blank = collectOidcSecrets({ OIDC_GOOGLE_CLIENT_ID: '   ', OIDC_GOOGLE_CLIENT_SECRET: '' });
  assert.deepEqual(blank, { secrets: {}, errors: [] }, 'whitespace-only values count as unset');
});

check('test-sec-043 [DIA-182]: Apple OIDC secrets accept only unset, static client secret, or signed-key triple', () => {
  const appleId = 'test-apple-client-id';
  const appleSecret = 'test-apple-client-secret-value';
  const appleTeam = 'test-apple-team-id';
  const appleKey = 'test-apple-key-id';
  const applePrivate = 'test-apple-private-key-value';

  assert.deepEqual(collectOidcSecrets({}).errors, []);

  const staticShape = collectOidcSecrets({
    OIDC_APPLE_CLIENT_ID: appleId,
    OIDC_APPLE_CLIENT_SECRET: appleSecret,
  });
  assert.deepEqual(staticShape.errors, []);
  assert.deepEqual(staticShape.secrets, {
    OIDC_APPLE_CLIENT_ID: appleId,
    OIDC_APPLE_CLIENT_SECRET: appleSecret,
  });

  const signedShape = collectOidcSecrets({
    OIDC_APPLE_CLIENT_ID: appleId,
    OIDC_APPLE_TEAM_ID: appleTeam,
    OIDC_APPLE_KEY_ID: appleKey,
    OIDC_APPLE_PRIVATE_KEY: applePrivate,
  });
  assert.deepEqual(signedShape.errors, []);
  assert.deepEqual(signedShape.secrets, {
    OIDC_APPLE_CLIENT_ID: appleId,
    OIDC_APPLE_TEAM_ID: appleTeam,
    OIDC_APPLE_KEY_ID: appleKey,
    OIDC_APPLE_PRIVATE_KEY: applePrivate,
  });

  const invalidShapes = [
    { OIDC_APPLE_CLIENT_ID: appleId },
    { OIDC_APPLE_CLIENT_SECRET: appleSecret },
    { OIDC_APPLE_CLIENT_ID: appleId, OIDC_APPLE_TEAM_ID: appleTeam, OIDC_APPLE_KEY_ID: appleKey },
    {
      OIDC_APPLE_CLIENT_ID: appleId,
      OIDC_APPLE_TEAM_ID: appleTeam,
      OIDC_APPLE_KEY_ID: appleKey,
      OIDC_APPLE_PRIVATE_KEY: applePrivate,
      OIDC_APPLE_CLIENT_SECRET: appleSecret,
    },
    { OIDC_APPLE_CLIENT_ID: appleId, OIDC_APPLE_CLIENT_SECRET: appleSecret, OIDC_APPLE_TEAM_ID: appleTeam },
  ];
  for (const env of invalidShapes) {
    const result = collectOidcSecrets(env);
    assert.equal(result.errors.length, 1, `must reject Apple shape: ${Object.keys(env).join(', ')}`);
    assert.match(result.errors[0], /OIDC_APPLE_CLIENT_ID/);
    assert.deepEqual(result.secrets, {});
  }
});

check('test-sec-044 [DIA-182]: writer emits only allowlisted secrets, trims values, and removes stale files when empty', () => {
  const dir = tempDir();
  try {
    const out = path.join(dir, 'oidc-secrets.json');
    fs.writeFileSync(out, '{"stale":true}');

    const empty = writeOidcSecretsFile({}, out);
    assert.deepEqual(empty, { ok: true, wrote: false, names: [], errors: [] });
    assert.equal(fs.existsSync(out), false, 'stale secrets file must be removed when there is nothing to send');

    const combined = writeOidcSecretsFile(
      {
        OIDC_GOOGLE_CLIENT_ID: `  ${googleId}  `,
        OIDC_GOOGLE_CLIENT_SECRET: googleSecret,
        OIDC_APPLE_CLIENT_ID: 'test-apple-client-id',
        OIDC_APPLE_CLIENT_SECRET: 'test-apple-client-secret-value',
        CLOUDFLARE_API_TOKEN: 'must-not-leak',
        OIDC_OTHER: 'must-not-leak',
      },
      out,
    );
    assert.equal(combined.ok, true);
    assert.equal(combined.wrote, true);
    assert.deepEqual(combined.names, [
      'OIDC_GOOGLE_CLIENT_ID',
      'OIDC_GOOGLE_CLIENT_SECRET',
      'OIDC_APPLE_CLIENT_ID',
      'OIDC_APPLE_CLIENT_SECRET',
    ]);
    const written = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.deepEqual(Object.keys(written).sort(), [...combined.names].sort());
    assert.equal(written.OIDC_GOOGLE_CLIENT_ID, googleId, 'surrounding whitespace is trimmed');
    for (const key of Object.keys(written)) assert.ok(OIDC_SECRET_NAMES.includes(key));

    const invalid = writeOidcSecretsFile({ OIDC_GOOGLE_CLIENT_ID: googleId }, out);
    assert.equal(invalid.ok, false);
    assert.equal(invalid.wrote, false);
    assert.equal(fs.existsSync(out), false, 'invalid env must not leave a partial/stale secrets file behind');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

check('test-sec-045 [DIA-182]: CLI writes the secrets file without printing values and fails closed on partial providers', () => {
  const dir = tempDir();
  try {
    const out = path.join(dir, 'oidc-secrets.json');

    const ok = runCli(['--out', out], cleanEnv({
      OIDC_GOOGLE_CLIENT_ID: googleId,
      OIDC_GOOGLE_CLIENT_SECRET: googleSecret,
      OIDC_IGNORED: 'test-ignored-value',
    }));
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /Prepared OIDC secrets file \(2 key\(s\): OIDC_GOOGLE_CLIENT_ID, OIDC_GOOGLE_CLIENT_SECRET\)/);
    assert.equal(ok.stdout.includes(googleId), false, 'stdout must not echo the client id value');
    assert.equal(ok.stdout.includes(googleSecret), false, 'stdout must not echo the secret value');
    assert.equal(ok.stderr.includes(googleSecret), false, 'stderr must not echo the secret value');
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), {
      OIDC_GOOGLE_CLIENT_ID: googleId,
      OIDC_GOOGLE_CLIENT_SECRET: googleSecret,
    });

    const partialOut = path.join(dir, 'partial.json');
    const partial = runCli(['--out', partialOut], cleanEnv({ OIDC_GOOGLE_CLIENT_SECRET: googleSecret }));
    assert.equal(partial.status, 1);
    assert.match(partial.stderr, /::error::Google OIDC requires both OIDC_GOOGLE_CLIENT_ID and OIDC_GOOGLE_CLIENT_SECRET/);
    assert.equal(partial.stdout.includes(googleSecret) || partial.stderr.includes(googleSecret), false);
    assert.equal(fs.existsSync(partialOut), false);

    const emptyOut = path.join(dir, 'empty.json');
    const empty = runCli(['--out', emptyOut], cleanEnv());
    assert.equal(empty.status, 0, empty.stderr);
    assert.match(empty.stdout, /without --secrets-file/);
    assert.equal(fs.existsSync(emptyOut), false);

    const usage = runCli([], cleanEnv());
    assert.equal(usage.status, 2);
    assert.match(usage.stderr, /usage: node scripts\/worker-oidc-secrets\.mjs --out <path>/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

check('test-sec-046 [DIA-182]: deploy-worker fetches /oidc from Infisical and cleans up the secrets file; docs name the new source of record', () => {
  const ci = fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const start = ci.indexOf('  deploy-worker:');
  const end = ci.indexOf('  simulation:', start);
  assert.ok(start >= 0 && end > start, 'deploy-worker job must exist before simulation');
  const job = ci.slice(start, end);
  assert.match(job, /secret-path: \/oidc/);
  assert.match(job, /node scripts\/worker-oidc-secrets\.mjs --out "\$RUNNER_TEMP\/oidc-secrets\.json"/);
  assert.match(job, /wrangler deploy --config "\$RUNNER_TEMP\/wrangler\.ci\.toml" --secrets-file "\$secrets_file"/);
  assert.match(job, /trap 'rm -f "\$secrets_file"' EXIT/);
  assert.match(job, /if \[ -s "\$secrets_file" \]/);

  const docs62 = fs.readFileSync(path.join(root, 'docs', '62-infisical-secrets.md'), 'utf8');
  assert.match(docs62, /`zodiacludo-worker-deploy` \| `prod` \| `\/oidc` \|/);
  assert.match(docs62, /worker-oidc-secrets\.mjs/);
  const docs41 = fs.readFileSync(path.join(root, 'docs', '41-operations-delivery.md'), 'utf8');
  const runbookStart = docs41.indexOf('### runbook secret OIDC đăng nhập');
  const runbookEnd = docs41.indexOf('## rollback', runbookStart);
  assert.ok(runbookStart >= 0 && runbookEnd > runbookStart);
  const runbook = docs41.slice(runbookStart, runbookEnd);
  assert.match(runbook, /\/oidc/);
  assert.match(runbook, /deploy-worker/);
  assert.match(runbook, /worker-oidc-secrets\.mjs/);
});

console.log(`\noidcSecrets.test.mjs: ${passed} passed`);
