# Infisical secrets integration

> Status: pilot implementation on `chore/infisical-vault-bootstrap`. Not active until the Infisical project, Machine Identities, GitHub variables, and OIDC trust bindings are created and the PR is merged.

This repository uses Infisical as the source of truth for CI credentials. Secret values never belong in source files, Wrangler config, README files, or this runbook.

## 1. Infisical project

Create a project named `diaryofagianna-secrets` (or use an existing approved project) with the environment slugs:

- `dev`
- `preview`
- `prod`

The workflows in this pilot use the `prod` environment.

Create these folders and one secret in each folder:

| Environment | Folder | Secret name | Purpose |
| --- | --- | --- | --- |
| `prod` | `/zodiacludo/ci/worker-deploy` | `CLOUDFLARE_API_TOKEN` | Worker deploy + remote D1 migrations |
| `prod` | `/zodiacludo/ci/d1-backup` | `CLOUDFLARE_API_TOKEN` | Scheduled D1 export only |

Use two different Cloudflare API tokens:

- Worker deploy token: only the Cloudflare account permissions required by the current deploy workflow — Workers Scripts Edit and D1 Edit/Write (remote migrations).
- Backup token: D1 Edit/Write only. Do not grant Workers Scripts Edit to the backup identity.

The backup token is separate from the Worker deploy token even though both are stored under the same environment and secret name. The folder path and Machine Identity determine which one a workflow can retrieve.

## 2. Machine Identities and OIDC trust

Create two Machine Identities and add each to the project with the minimum project role required to read its assigned folder:

| Machine Identity | GitHub Environment | Folder permission |
| --- | --- | --- |
| `gh-zodiacludo-worker-deploy` | `production` | Read only: `/zodiacludo/ci/worker-deploy` |
| `gh-zodiacludo-d1-backup` | `backup` | Read only: `/zodiacludo/ci/d1-backup` |

For both identities, configure OIDC Auth with:

- OIDC discovery URL: `https://token.actions.githubusercontent.com`
- Issuer: `https://token.actions.githubusercontent.com`
- Audience: `https://github.com/diaryofagianna`
- No Universal Auth client secret; use OIDC only.
- Limit the identity to the appropriate project and folder. Do not grant project-wide secret read when folder-level access is available. If folder-scoped access is unavailable in the selected plan, use separate Infisical projects for the two trust boundaries rather than granting both identities broad access.

**Important: immutable GitHub subject claims.** This repository was created after 2026-07-15. GitHub's immutable subject format includes permanent owner and repository IDs. Use the exact subject below rather than the legacy `repo:owner/repo:environment:name` pattern:

- Worker deploy identity: `repo:diaryofagianna@204512277/zodiacludo@1503170752:environment:production`
- D1 backup identity: `repo:diaryofagianna@204512277/zodiacludo@1503170752:environment:backup`

The GitHub environment name in the subject is case-sensitive. Do not reuse either identity for another repository or environment. The workflow jobs already request `id-token: write`; keep that permission scoped to these jobs only.

## 3. GitHub repository setup

Create the GitHub environment `backup` in Settings → Environments. Restrict deployments to `main`; do not add a required reviewer because the scheduled backup must run unattended. Keep the existing `production` environment protected with its required reviewer and main-branch restriction.

Add these **repository Actions variables** (not secrets):

| Variable | Value |
| --- | --- |
| `INFISICAL_PROJECT_SLUG` | Project slug shown by Infisical |
| `INFISICAL_DEPLOY_IDENTITY_ID` | ID of `gh-zodiacludo-worker-deploy` |
| `INFISICAL_BACKUP_IDENTITY_ID` | ID of `gh-zodiacludo-d1-backup` |
| `CLOUDFLARE_ACCOUNT_ID` | Existing Cloudflare account ID |
| `CLOUDFLARE_D1_DATABASE_ID` | Existing D1 database ID |
| `D1_BACKUP_AGE_RECIPIENT` | Existing age public recipient (`age1…`) |

Identity IDs and resource IDs are identifiers, not credentials. Never put an Infisical client secret or Cloudflare token in repository variables.

The workflows use the Infisical GitHub Action pinned to commit `d2e351f16c6ca20d17c85e6c992e04bdeb64e87d` (v1.0.18). The action exports the selected secret to the environment for subsequent steps. Do not add `set -x`, `echo`, shell tracing, or diagnostic dumps that could reveal it.

## 4. Local CLI on Windows

Install the CLI:

```powershell
winget install infisical
```

Sign in and initialize the repository:

```powershell
infisical login
infisical init
```

Choose the `diaryofagianna-secrets` project. The generated `.infisical.json` stores project/workspace configuration, not secret values; it may be committed if your normal repository policy allows it. Do not commit exported secret files.

Run a trusted local development process with only the development environment and its project path:

```powershell
infisical run --env=dev --path=/zodiacludo/local -- npm run dev
```

Create separate, low-privilege development credentials in the `dev` environment. Never use the production deploy or backup token for local development.

**Do not launch Claude Code, Codex, Cursor, or another AI coding agent as a child of `infisical run` when real secrets are injected.** Child processes inherit those environment variables and the agent can read them. Start only the trusted server/CLI process with injected secrets; keep the agent in a separate process/session with no secret-bearing environment.

## 5. AI Coding Agent access model

Use these boundaries:

1. The agent can inspect source, variable names, schemas, and deployment instructions; it does not receive production values.
2. GitHub Actions receives a job-scoped credential through OIDC only after the workflow runs in its approved GitHub environment.
3. A local trusted server may receive development secrets at process start through Infisical CLI.
4. When an agent must call an external API without possessing its credential, evaluate Infisical Agent Vault. Give the agent a short-lived session and an access bundle restricted to exact hosts, HTTP methods, and paths. Keep the proxy credential and proxy control material outside the agent's filesystem where possible. A proxy only protects traffic actually routed through it; direct network calls or local process inspection are separate risks.

Never give an AI agent the Infisical administrator account, a machine-identity client secret, or an unrestricted production token.

## 6. Cutover and verification

1. Create the project, secrets, Machine Identities, folder grants, OIDC bindings, GitHub environment, and variables above.
2. Open the draft PR and verify the workflow files against the configured project/identity IDs. Do not paste secret values into PR comments or chat.
3. Run CI on the PR; the verify job should remain secret-free.
4. After merge, dispatch **CI** on `main` and approve the existing `production` environment. Confirm Worker deploy and `/health`.
5. Run **D1 off-site backup** manually once. Confirm the encrypted artifact exists and can be decrypted using the separately held age private key; do not upload that private key to Infisical, GitHub, or this repository.
6. Only after both paths pass, remove the old GitHub repository secret `CLOUDFLARE_API_TOKEN`. First confirm no other workflow still references it.
7. Keep the existing production reviewer gate, scheduled backup retention, and encrypted-artifact design unchanged.

## 7. Rollout beyond this repository

This is a pilot, not a claim that every repository has been migrated. Inventory each repository's runtime platform and workflow before moving any credential. Keep platform-managed runtime secrets (for example, Vercel/Grok-injected values) in their current provider until a tested Infisical sync/integration is deliberately selected. In particular, never move server-side values to `VITE_*` or another browser-exposed variable.

The `my-ai-memory` repository is a documentation vault and must never contain secret values.
