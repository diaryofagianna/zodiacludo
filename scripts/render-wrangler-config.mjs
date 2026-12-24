#!/usr/bin/env node
/**
 * Render the Cloudflare deployment config for CI.
 *
 * `wrangler.toml` intentionally keeps no account id and no D1 database id:
 * both live in GitHub Actions repository variables
 * (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, see docs/33 and docs/41).
 * Wrangler has no `$VAR` templating for config fields, so every remote command
 * in CI gets a generated copy via `--config`.
 *
 * Usage:
 *   node scripts/render-wrangler-config.mjs --out "$RUNNER_TEMP/wrangler.ci.toml"
 *
 * Reads `wrangler.toml`, replaces the two id lines (commented placeholders in
 * the source) with the values from the environment, and writes the result.
 * Exits non-zero when a variable is missing so CI fails before any remote call.
 *
 * Wrangler resolves relative paths (`main`, `migrations_dir`) against the
 * directory of the config file, so a rendered config written to `/tmp` or
 * `$RUNNER_TEMP` would look for the Worker entry point in `/tmp`. Those two
 * fields are therefore rewritten to absolute paths rooted at the repository.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args[outIdx + 1] : null;

if (!out) {
  console.error('usage: node scripts/render-wrangler-config.mjs --out <path>');
  process.exit(2);
}

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID?.trim();

const missing = [];
if (!accountId) missing.push('CLOUDFLARE_ACCOUNT_ID');
if (!databaseId) missing.push('CLOUDFLARE_D1_DATABASE_ID');
if (missing.length) {
  console.error(`::error::Missing CI variable(s): ${missing.join(', ')}`);
  process.exit(1);
}

let toml = readFileSync(path.join(root, 'wrangler.toml'), 'utf8');

const accountLine = /^#[^\n]*account_id[^\n]*\n(?:#.*\n)*/m;
const databaseLine = /^# [^\n]*database_id[^\n]*\n/m;

const withAccount = toml.replace(accountLine, `account_id = "${accountId}"\n`);
const withDatabase = withAccount.replace(databaseLine, `database_id = "${databaseId}"\n`);

if (withAccount === toml || withDatabase === withAccount) {
  console.error('::error::Could not find the account_id / database_id placeholder lines in wrangler.toml');
  process.exit(1);
}

let rendered = withDatabase;
for (const key of ['main', 'migrations_dir']) {
  const field = new RegExp(`^(${key}\\s*=\\s*")([^"]+)(")`, 'm');
  rendered = rendered.replace(field, (_, pre, value, post) => {
    const absolute = path.isAbsolute(value) ? value : path.resolve(root, value);
    // A Windows absolute path contains backslashes, which TOML reads as escape
    // introducers ("C:\Users" is an invalid unicode escape). Emit the escaped body.
    return `${pre}${JSON.stringify(absolute).slice(1, -1)}${post}`;
  });
}

writeFileSync(out, rendered, 'utf8');
console.log(`rendered ${path.relative(root, out)} (account ${accountId.slice(0, 8)}..., database ${databaseId.slice(0, 8)}...)`);
