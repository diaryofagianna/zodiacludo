# Infisical secrets integration

> Status: integration live on `main`. `deploy-worker` retrieves `CLOUDFLARE_API_TOKEN` from `/` and sign-in provider secrets from `/oidc` through GitHub OIDC (added 2026-12-28, DIA-182; production run evidence is in `docs/41` changelog). D1 backup and Worker deployment are verified end-to-end on production; Apple sign-in remains pending an Apple Developer account.

This repository contains no secret values. Infisical is the source of record for CI credentials.

## 1. Central organization and project layout

Use one Infisical organization as the central control plane for `diaryofagianna`, with separate projects for each repository and trust boundary.

| Infisical project | Environment | Path | Secret | Purpose |
| --- | --- | --- | --- | --- |
| `zodiacludo-worker-deploy` | `prod` | `/` | `CLOUDFLARE_API_TOKEN` | Worker deploy + remote D1 migrations |
| `zodiacludo-worker-deploy` | `prod` | `/oidc` | `OIDC_GOOGLE_CLIENT_ID`, `OIDC_GOOGLE_CLIENT_SECRET`, `OIDC_APPLE_*` | Sign-in provider secrets synced by `deploy-worker` |
| `zodiacludo-d1-backup` | `prod` | `/` | `CLOUDFLARE_API_TOKEN` | Scheduled D1 export only |

Use different Cloudflare tokens: deploy requires Workers Scripts Edit and D1 Edit/Write as needed; backup requires D1 Edit/Write only. Keep the project single-purpose and do not add imports. The pinned GitHub Secrets Action (`v1.0.18`) supports `secret-name` (verified in `action.yaml` and `src/index.ts` at that commit): the root fetch in `deploy-worker` and the one in `d1-backup` both set `secret-name: CLOUDFLARE_API_TOKEN`, `recursive: false`, and `include-imports: false`, so only that single secret is read from `/`. Keeping only `CLOUDFLARE_API_TOKEN` at the project root remains good hygiene.

OIDC provider secrets live in the same project under `/oidc`, not at the root. `deploy-worker` runs the pinned action a second time with `secret-path: /oidc` and no `secret-name`, so the action exports every secret in that folder with `core.setSecret` masking. `scripts/worker-oidc-secrets.mjs` then copies only the allowlisted provider keys into `$RUNNER_TEMP/oidc-secrets.json` after validating provider shapes (Google both-or-neither; Apple unset, static client secret, or signed-key triple), and `wrangler deploy --secrets-file` uploads them atomically with the Worker version. The flag is additive: omitted keys are never deleted from the Worker, and when `/oidc` holds no allowlisted key the helper writes no file and the deploy runs without `--secrets-file`. Provider setup and the break-glass `wrangler secret put/delete` path stay in `docs/41` ([runbook OIDC](41-operations-delivery.md#runbook-oidc)).

For later repositories, create separate projects such as `fengtu-yicang-runtime`, `thelittlesoundarchive-deploy`, and `littleride-deploy`. Do not put all production credentials in one project.

## 2. Roles and plan boundaries

Infisical's current RBAC docs say built-in project roles, including **Viewer** (read-only) and **No Access**, are available on every plan. Give each Machine Identity organization-level **No Access**, then add it only to its matching Secrets Management project with **Viewer**. Viewer can read secret values but cannot create, edit, or delete resources. Keep production projects single-purpose because built-in roles apply across the project. Folder-level access and custom roles are paid-plan features; use Pro only if finer-grained permissions inside a project are needed.

Use separate development projects for local-only credentials. Do not add development secrets to these production projects.

## 3. Machine Identities and GitHub OIDC

| Identity | GitHub Environment | Infisical project |
| --- | --- | --- |
| `gh-zodiacludo-worker-deploy` | `production` | `zodiacludo-worker-deploy` |
| `gh-zodiacludo-d1-backup` | `backup` | `zodiacludo-d1-backup` |

For each identity: set organization role to **No Access**; add only to its matching project with **Viewer**; configure OIDC Auth; remove the default Universal Auth method; and set a short token TTL suitable for one CI job.

- Discovery URL and issuer: `https://token.actions.githubusercontent.com`
- Audience: `https://github.com/diaryofagianna`
- Deploy subject: `repo:diaryofagianna@204512277/zodiacludo@1503170752:environment:production`
- Backup subject: `repo:diaryofagianna@204512277/zodiacludo@1503170752:environment:backup`

The repository was created after GitHub's 2026-07-15 immutable-subject rollout. The numeric IDs above were read from GitHub metadata. Subject values are case-sensitive; update them if repository or environment identity changes. Never leave Subject or Audiences blank.

### Machine Identity UI runbook

Repeat this procedure once for each production identity:

1. In the Infisical organization, open **Access Control → Machine Identities → Create**.
2. For the deployment identity, use the name `gh-zodiacludo-worker-deploy`; for backup, use `gh-zodiacludo-d1-backup`.
3. Set the organization role to **No Access**. Create the identity.
4. Open the identity's **Authentication** section. Remove the default **Universal Auth** method, then add **OIDC Auth**.
5. Enter the discovery URL and issuer above. Leave **CA Certificate** empty for GitHub Actions. Paste the matching immutable Subject exactly as listed above. Add the Audience exactly as listed above. Leave **Claims** empty unless a separately reviewed claim restriction is introduced.
6. Save the OIDC configuration. Do not create or retain a Universal Auth client secret for these CI identities.
7. Open the matching Secrets Management project → **Access Control → Machine Identities → Add Machine Identity to Project → Assign Existing**. Add only its corresponding identity and assign project role **Viewer**.
8. In each project, create/verify the environment slug `prod`; store exactly one root secret named `CLOUDFLARE_API_TOKEN`. Use a different least-privilege Cloudflare token in each project.

Use the identity names with the `gh-` prefix above. These are the canonical names for this repository's runbook; do not substitute project IDs for identity names. The project role **Viewer** is intentional: it permits reading the secret but not managing project resources.

### Production OIDC validation (no separate smoke test)

Do not create a temporary test project, identity, secret, GitHub environment, or pull-request workflow. The first OIDC exchange is validated by the real production workflows after this PR is merged.

1. Before merging, verify that both production Machine Identities have the exact OIDC issuer, audience, and immutable subject above; each identity must have organization role **No Access** and **Viewer** only on its matching project.
2. Confirm that the GitHub repository variables and the `production` / `backup` environments are configured as described below. Keep `production` restricted to `main` with its required reviewer; restrict `backup` to `main`.
3. After merge, run the Worker deployment workflow from `main` and approve the `production` environment. Confirm that the Infisical action completes, the deployment succeeds, and the Worker health endpoint responds successfully.
4. Run the D1 backup workflow. Confirm that the Infisical action completes, the encrypted backup artifact is produced, and the artifact can be decrypted with the separately held age private key.
5. If either workflow fails during OIDC authentication or secret retrieval, keep the old GitHub repository secret in place. Check the exact identity ID, project ID, project Viewer assignment, environment name, issuer, audience, and subject. Do not print or paste secret values into logs, PR comments, or chat.

Because there is no pre-merge OIDC test, the first real workflow run is the first integration verification. Do not describe OIDC as verified until the corresponding production workflow has succeeded.

## 4. GitHub configuration

At Settings → Environments, keep `production` restricted to `main` with its existing required reviewer. Create `backup`, restrict it to `main`, and do not require a reviewer if unattended scheduled backups are intended.

Add these repository Actions variables:

| Variable | Purpose |
| --- | --- |
| `INFISICAL_DEPLOY_IDENTITY_ID` | Worker deploy identity ID |
| `INFISICAL_DEPLOY_PROJECT_ID` | Infisical project ID for `zodiacludo-worker-deploy` |
| `INFISICAL_BACKUP_IDENTITY_ID` | D1 backup identity ID |
| `INFISICAL_BACKUP_PROJECT_ID` | Infisical project ID for `zodiacludo-d1-backup` |
| `CLOUDFLARE_ACCOUNT_ID` | Existing Cloudflare account ID |
| `CLOUDFLARE_D1_DATABASE_ID` | Existing D1 database ID |
| `D1_BACKUP_AGE_RECIPIENT` | Existing age public recipient |

Identity IDs, project IDs, and resource IDs are identifiers, not credentials. For `INFISICAL_DEPLOY_PROJECT_ID` and `INFISICAL_BACKUP_PROJECT_ID`, copy the actual Project ID from each Infisical project's details; do not put the project slug in these variables. The pinned action's `project-id` input sends this value as `workspaceId`. Never put client secrets or Cloudflare tokens in GitHub Variables.

The workflows pin `Infisical/secrets-action` to commit `d2e351f16c6ca20d17c85e6c992e04bdeb64e87d` (tag `v1.0.18`). It exchanges the GitHub OIDC JWT at `POST https://app.infisical.com/api/v1/auth/oidc-auth/login` (`identityId` + `jwt`), then exports `CLOUDFLARE_API_TOKEN` via `core.setSecret` (log masking) and `core.exportVariable` (`GITHUB_ENV`, visible to subsequent steps). Both workflows set `oidc-audience: https://github.com/diaryofagianna` explicitly (this is also GitHub's default audience for repository tokens when `oidc-audience` is omitted). They fetch the token only after `npm ci`, config rendering, and `wrangler deploy --dry-run` (dry-run does not call the Cloudflare API, verified exit 0 without a token). Remote `Preflight` calls (`deployments list`, `d1 migrations list --remote`) run **after** the fetch because they fail with exit 1 when `CLOUDFLARE_API_TOKEN` is absent. Never log environment values or enable shell tracing after injection.

In `deploy-worker`, the same action runs again for `secret-path: /oidc` (no `secret-name`, `recursive: false`, `include-imports: false`) right after the root credential fetch. `Prepare OIDC secrets file` runs `scripts/worker-oidc-secrets.mjs --out "$RUNNER_TEMP/oidc-secrets.json"` under `umask 077`; the script fails the job on a partial or mixed provider shape and prints key names only, never values. The deploy step traps `EXIT` to `rm -f` the file and passes `--secrets-file` only when the file is non-empty. Because the upload is additive, deleting a key from `/oidc` stops future updates but does not remove the existing Worker secret; use the break-glass `wrangler secret delete` command in `docs/41` when a provider must be turned off.

## 5. Local CLI on Windows

Install with the official Winget package:

```powershell
winget install infisical
```

From the repository directory:

```powershell
infisical --version
infisical login
infisical login status
infisical init
```

Current CLI creates `.infisical.yaml`; older versions may create `.infisical.json`. The file contains project configuration, not secret values, and is safe to commit after verifying the selected project.

Use a separate development-only project for local credentials:

```powershell
infisical secrets-manager run --env=dev --path=/local -- npm run dev
```

`infisical secrets-manager run` injects secrets into the child process environment. **Do not launch Claude Code, Codex, Cursor, or another AI agent as that child process.** A same-user desktop agent may inspect other processes; use an isolated sandbox/VM and a separately hosted proxy when raw-secret isolation is required.

## 6. AI Coding Agent access model

**Code/build/deploy:** the agent edits code and workflows but has no production Infisical login, production environment variables, or long-lived production token. GitHub Actions obtains the Cloudflare token through OIDC only inside the protected job. Keep production deployment behind the reviewed GitHub workflow.

**Third-party APIs — Agent Vault:** create a separate Agent Vault project. Configure services for only required API hosts, HTTP methods, and paths; put them in task-specific access bundles; set proxy traffic policy to **Service hosts only**; issue short-lived sessions and revoke them when finished. Session logs record requests. Run the proxy on a separate host or isolated sidecar from the agent, ideally on the same private network. Do not expose the proxy token or proxy CA private key to the agent. The agent gets a session token; the proxy attaches provider credentials. For desktop apps using MCP services, use the Agent Vault MCP Gateway.

Limitations: Agent Vault proxy supports HTTP/1.1, not WebSocket or HTTP/2-only traffic. Test every required SDK/tool. Do not broker the production Worker deploy token to an autonomous agent. Never give an agent an Infisical admin login, Machine Identity client secret, proxy token, proxy CA private key, or raw production API token.

## 7. Cutover and verification

1. Create the two Secrets Management projects, their `prod` environments, and distinct least-privilege Cloudflare tokens.
2. Create the two production Machine Identities exactly as described above; assign each only to its matching project as **Viewer** and remove Universal Auth.
3. Set GitHub Actions repository variables and create the `backup` environment. Keep `production` restricted to `main` with the existing required reviewer; restrict `backup` to `main`.
4. Review the draft PR; verify project IDs, identity IDs, environments, action pin, and exact OIDC subjects. Never paste secret values into PR comments or chat.
5. Run PR CI. The ordinary `verify` job must remain secret-free; PR CI does not authenticate to production Infisical.
6. After merge, dispatch the Worker deployment workflow from `main`, approve `production`, and verify that Infisical secret retrieval (`/` and `/oidc`), deployment, and the `/health` endpoint all succeed.
7. Run the D1 backup workflow and verify that Infisical secret retrieval succeeds, an encrypted artifact is produced, and it can be decrypted with the separately held age private key. Never upload the private key to Infisical, GitHub, or this repository.
8. If either production workflow fails, retain the old GitHub repository secret `CLOUDFLARE_API_TOKEN` and troubleshoot OIDC / Infisical configuration before retrying.
9. Only after both production paths pass, remove the old GitHub repository secret `CLOUDFLARE_API_TOKEN`, after checking for remaining references.
10. Preserve the production reviewer gate, backup schedule, retention, and encryption.

## 8. Rollout beyond this repository

This is a pilot, not a claim that every repository has been migrated. Inventory each active repository's runtime platform, workflows, and permissions before moving credentials. Do not migrate archived repositories unless reactivated.

For `fengtu-yicang`, keep platform-managed values such as `XAI_API_KEY` and `DATABASE_URL` in the existing app platform until a tested Infisical sync is deliberately selected. Keep them server-side; never move them to `VITE_*` variables.

The private `my-ai-memory` repository is documentation/memory only and must remain secret-free. It may record secret names, project IDs, environment slugs, owners, and rotation procedures, but never secret values, client secrets, recovery codes, or tokens.
