#!/usr/bin/env node
/**
 * Build the `wrangler deploy --secrets-file` payload for OIDC provider secrets.
 *
 * `deploy-worker` fetches all secrets under Infisical path `/oidc`
 * (project `zodiacludo-worker-deploy`, env `prod`, see docs/62) through the
 * pinned Infisical action, which exports them into the step environment. This
 * script copies only the allowlisted provider keys into a JSON file consumed
 * by `wrangler deploy --secrets-file`, after checking provider shapes so a
 * half-configured provider fails the job before any upload:
 *
 * - Google: `OIDC_GOOGLE_CLIENT_ID` + `OIDC_GOOGLE_CLIENT_SECRET`, or neither.
 * - Apple: none, or `OIDC_APPLE_CLIENT_ID` + `OIDC_APPLE_CLIENT_SECRET`,
 *   or `OIDC_APPLE_CLIENT_ID` + `OIDC_APPLE_TEAM_ID` + `OIDC_APPLE_KEY_ID` +
 *   `OIDC_APPLE_PRIVATE_KEY` (the two Apple shapes are mutually exclusive).
 *
 * `wrangler deploy --secrets-file` is additive: keys omitted from the payload
 * are not deleted from the Worker. Removing a provider therefore still needs
 * the break-glass `wrangler secret delete` step in docs/41.
 *
 * When no allowlisted key is present the output file is not written (and any
 * stale file at `--out` is removed) so CI deploys without `--secrets-file`.
 * Secret values are never printed; only key names and counts reach stdout or
 * error messages.
 *
 * Usage:
 *   node scripts/worker-oidc-secrets.mjs --out "$RUNNER_TEMP/oidc-secrets.json"
 */
import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const OIDC_SECRET_NAMES = [
  'OIDC_GOOGLE_CLIENT_ID',
  'OIDC_GOOGLE_CLIENT_SECRET',
  'OIDC_APPLE_CLIENT_ID',
  'OIDC_APPLE_CLIENT_SECRET',
  'OIDC_APPLE_TEAM_ID',
  'OIDC_APPLE_KEY_ID',
  'OIDC_APPLE_PRIVATE_KEY',
];

/**
 * Collect and validate allowlisted OIDC secrets from an environment object.
 * @param {Record<string, string | undefined>} env
 * @returns {{ secrets: Record<string, string>, errors: string[] }}
 */
export function collectOidcSecrets(env) {
  const secrets = {};
  for (const name of OIDC_SECRET_NAMES) {
    const raw = env?.[name];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (value) secrets[name] = value;
  }
  const has = (name) => Object.hasOwn(secrets, name);
  const errors = [];

  const googleId = has('OIDC_GOOGLE_CLIENT_ID');
  const googleSecret = has('OIDC_GOOGLE_CLIENT_SECRET');
  if (googleId !== googleSecret) {
    errors.push(
      'Google OIDC requires both OIDC_GOOGLE_CLIENT_ID and OIDC_GOOGLE_CLIENT_SECRET, or neither.',
    );
  }

  const appleId = has('OIDC_APPLE_CLIENT_ID');
  const appleClientSecret = has('OIDC_APPLE_CLIENT_SECRET');
  const appleTeamId = has('OIDC_APPLE_TEAM_ID');
  const appleKeyId = has('OIDC_APPLE_KEY_ID');
  const applePrivateKey = has('OIDC_APPLE_PRIVATE_KEY');
  if (appleId || appleClientSecret || appleTeamId || appleKeyId || applePrivateKey) {
    const staticSecret = appleId && appleClientSecret && !appleTeamId && !appleKeyId && !applePrivateKey;
    const signedSecret = appleId && !appleClientSecret && appleTeamId && appleKeyId && applePrivateKey;
    if (!staticSecret && !signedSecret) {
      errors.push(
        'Apple OIDC must be unset, OIDC_APPLE_CLIENT_ID + OIDC_APPLE_CLIENT_SECRET, or OIDC_APPLE_CLIENT_ID + OIDC_APPLE_TEAM_ID + OIDC_APPLE_KEY_ID + OIDC_APPLE_PRIVATE_KEY.',
      );
    }
  }

  return { secrets: errors.length ? {} : secrets, errors };
}

/**
 * Write the JSON payload for `wrangler deploy --secrets-file`, or remove a
 * stale file when there is nothing (valid) to send.
 * @param {Record<string, string | undefined>} env
 * @param {string} outPath
 * @returns {{ ok: boolean, wrote: boolean, names: string[], errors: string[] }}
 */
export function writeOidcSecretsFile(env, outPath) {
  const { secrets, errors } = collectOidcSecrets(env);
  if (errors.length) {
    rmSync(outPath, { force: true });
    return { ok: false, wrote: false, names: [], errors };
  }
  const names = Object.keys(secrets);
  if (names.length === 0) {
    rmSync(outPath, { force: true });
    return { ok: true, wrote: false, names, errors: [] };
  }
  writeFileSync(outPath, `${JSON.stringify(secrets, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  chmodSync(outPath, 0o600);
  return { ok: true, wrote: true, names, errors: [] };
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const invoked = path.resolve(process.argv[1]);
  const self = path.resolve(fileURLToPath(import.meta.url));
  return process.platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self;
}

if (isMainModule()) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;
  if (!outPath) {
    console.error('usage: node scripts/worker-oidc-secrets.mjs --out <path>');
    process.exit(2);
  }
  const result = writeOidcSecretsFile(process.env, outPath);
  if (!result.ok) {
    for (const error of result.errors) console.error(`::error::${error}`);
    process.exit(1);
  }
  if (!result.wrote) {
    console.log('No allowlisted OIDC secrets in the environment; deploy proceeds without --secrets-file.');
    process.exit(0);
  }
  console.log(`Prepared OIDC secrets file (${result.names.length} key(s): ${result.names.join(', ')}).`);
}
