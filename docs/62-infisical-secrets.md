# Infisical secrets integration

> Status: pilot branch `chore/infisical-vault-bootstrap`. The repository workflows are prepared, but this integration is **not active** until the Infisical projects, Machine Identities, OIDC trust, GitHub environments/variables, and credentials are configured and the PR is merged.

This repository contains no secret values. Infisical is the intended source of record for CI credentials; GitHub Actions retrieves only the one variable required by each job.

## 1. Central organization and project layout

Use one Infisical organization as the central control plane for `diaryofagianna`. Use separate projects for each repository trust boundary and, where necessary, separate projects for distinct high-impact operations.

For this pilot, create these two projects:

| Infisical project | Environment | Secret path | Secret name | Purpose |
| --- | --- | --- | --- | --- |
| `zodiacludo-worker-deploy` | `prod` | `/` | `CLOUDFLARE_API_TOKEN` | Worker deploy + remote D1 migrations |
| `zodiacludo-d1-backup` | `prod` | `/` | `CLOUDFLARE_API_TOKEN` | Scheduled D1 export only |

The values must be **different Cloudflare API tokens**:

- Worker deploy: grant only the Cloudflare permissions required by the current deploy workflow (Workers Scripts Edit and D1 Edit/Write for remote migrations).
- D1 backup: grant D1 Edit/Write only. Do not grant Workers Scripts Edit to the backup token.

Keeping these operations in separate projects makes the project boundary the primary isolation boundary. Do not add unrelated secrets to either project.

For subsequent repositories, create a separate project per repository or trust boundary, for example `fengtu-yicang-runtime`, `thelittlesoundarchive-deploy`, or `littleride-deploy`. Do not place every repository's credentials into one shared project merely because the organization is central.

## 2. Infisical plan and permission boundary

The current Infisical Secrets Management pricing page lists Free as up to 5 identities and unlimited projects. It lists Access Controls (RBAC) as a Pro feature. This matters:

- **Free-compatible pilot:** use the two separate projects above and the two OIDC identities below. This isolates the two credential sets by project, but it is not a substitute for a verified read-only role. Keep only the one necessary secret in each project and treat the corresponding workflow identity as highly sensitive.
- **Strict least-privilege:** use the Pro Access Controls feature and assign each Machine Identity a read-only project role (for example, Viewer). Do not grant Member/Admin when the workflow only needs to read a secret. If the project UI cannot enforce a Viewer/read-only role on the chosen plan, do not claim that the identity is read-only.

Free currently supports up to three environments per project. Use the defaults `dev`, `staging` (or `preview`), and `prod`; avoid creating additional environments unless the plan allows them.

Pricing and plan details can change. Confirm the current plan in the Infisical billing screen before relying on folder-level grants or RBAC.

## 3. Machine Identities and GitHub OIDC

Create two Machine Identities:

| Machine Identity | GitHub Environment | Infisical project |
| --- | --- | --- |
| `gh-zodiacludo-worker-deploy` | `production` | `zodiacludo-worker-deploy` |
| `gh-zodiacludo-d1-backup` | `backup` | `zodiacludo-d1-backup` |

Add each identity only to its matching Infisical project. On Pro, assign the Viewer/read-only project role. Never reuse either identity for another repository or operation.

Configure OIDC Auth on both identities:

- Issuer (`iss`): `https://token.actions.githubusercontent.com`
- Audience (`aud`): `https://github.com/diaryofagianna` (GitHub's default audience is the repository owner's URL)
- Subject (`sub`) for deploy: `repo:diaryofagianna@204512277/zodiacludo@1503170752:environment:production`
- Subject (`sub`) for backup: `repo:diaryofagianna@204512277/zodiacludo@1503170752:environment:backup`

The repository was created on 2026-12-19, after GitHub's 2026-07-15 rollout of immutable subject claims. The owner ID and repository ID above were read from the GitHub repository metadata. Keep the environment names exactly as written; the subject is case-sensitive. GitHub documents the immutable subject format and default audience behavior. If you change the environment name, repository owner, or repository, update the OIDC trust binding as well.

Use OIDC, not Universal Auth client secrets, for GitHub Actions. The workflow jobs that fetch Infisical secrets already have `id-token: write` scoped at job level.

## 4. GitHub repository setup

In `diaryofagianna/zodiacludo`, open Settings → Environments:

- Keep `production` restricted to `main` and retain its existing required reviewer.
- Create `backup`, restrict it to `main`, and do not require a reviewer if unattended scheduled backups are intended. The workflow only receives the backup credential inside this environment.

Add these **repository Actions variables** (not secret values):

| Variable | Purpose |
| --- | --- |
| `INFISICAL_DEPLOY_IDENTITY_ID` | Machine Identity ID for Worker deploy |
| `INFISICAL_DEPLOY_PROJECT_SLUG` | Infisical project slug `zodiacludo-worker-deploy` |
| `INFISICAL_BACKUP_IDENTITY_ID` | Machine Identity ID for D1 backup |
| `INFISICAL_BACKUP_PROJECT_SLUG` | Infisical project slug `zodiacludo-d1-backup` |
| `CLOUDFLARE_ACCOUNT_ID` | Existing Cloudflare account ID |
| `CLOUDFLARE_D1_DATABASE_ID` | Existing D1 database ID |
| `D1_BACKUP_AGE_RECIPIENT` | Existing age public recipient (`age1…`) |

Identity IDs, project slugs, account IDs, and database IDs are identifiers/configuration, not credentials. Never put the Infisical Client Secret or Cloudflare API token in GitHub Variables.

The workflows use `Infisical/secrets-action` pinned to commit `d2e351f16c6ca20d17c85e6c992e04bdeb64e87d` (v1.0.18). They fetch one named secret from the root path; the action exports it as an environment variable for subsequent steps. No `.env` file is written.

## 5. Local CLI on Windows

Install the official CLI (the official Infisical CLI repository lists Winget and Scoop for Windows):

```powershell
winget install infisical
```

Then, from the repository directory:

```powershell
infisical login
infisical init
```

Select the correct project for this repository. The generated `.infisical.json` is project/environment configuration, not a secret; review it before committing and never put secret values into it.

Start a trusted development process with only the development environment and the project's local path:

```powershell
infisical run --env=dev --path=/local -- npm run dev
```

Use separate, low-privilege development credentials in `dev`. Do not use production Cloudflare credentials or backup credentials for local development.

Important process boundary: `infisical run` injects secret values into the child process environment. **Do not launch Claude Code, Codex, Cursor, or another AI agent as that child process.** The agent and trusted application process must be separate. A same-user desktop agent may still inspect other local processes or route around a proxy; use a controlled sandbox/container/VM when the requirement is that the agent must never see the raw credential.

## 6. AI Coding Agent access model

Use two distinct modes:

**Code/build/deploy mode:** the agent edits source and workflows but has no Infisical production login, no production environment variables, and no long-lived production token. GitHub Actions receives the credential through OIDC only in the approved job. The agent can request a deploy by changing reviewed code or dispatching a workflow, but cannot read the raw token.

**External API mode:** where an agent must call a third-party API, evaluate Infisical Agent Vault. It uses an HTTPS proxy to attach the real credential outside the agent process. Define an access bundle for exact hosts, HTTP methods, paths, and MCP tools; issue short-lived sessions and revoke them after the task. Agent Vault is currently described by Infisical as in preview, so verify availability and pricing in the account before depending on it. It is designed for controlled environments such as sandboxes, containers, Kubernetes, or VMs. A laptop proxy alone is not a hard security boundary if the agent can bypass it.

Do not provide an AI agent with an Infisical administrator login, a Machine Identity client secret, or a raw production API token.

## 7. Cutover and verification

1. Create both Infisical projects, `prod` environments, secrets, Machine Identities, and OIDC trust bindings.
2. Set GitHub repository variables and create the `backup` environment with the branch restriction above.
3. Open the draft PR. Confirm the project slugs, identity IDs, environment names, and OIDC subjects match the Infisical settings. Do not paste secret values into PR comments or chat.
4. Run CI on the PR; the verify job must stay secret-free.
5. After merging, dispatch **CI** on `main` and approve the existing `production` environment. Confirm Worker deploy and `/health`.
6. Run **D1 off-site backup** manually. Confirm an encrypted artifact exists and can be decrypted using the separately held age private key. Do not upload the private key to Infisical, GitHub, or this repository.
7. Only after both paths pass, remove the old GitHub repository secret `CLOUDFLARE_API_TOKEN`, after verifying no other workflow still references it.
8. Keep the existing production reviewer gate, scheduled backup retention, and encrypted artifact design unchanged.

## 8. Rollout beyond this repository

This is a pilot, not a claim that every repository has been migrated. Inventory each active repository's runtime platform, workflows, and required permissions before moving any credential. Archived repositories should not be migrated unless reactivated.

For `fengtu-yicang`, keep platform-managed runtime values such as `XAI_API_KEY` and `DATABASE_URL` in the existing app platform until a tested Infisical-to-platform sync is deliberately selected. Its project instructions say not to create `.env` files and to keep these values server-only; never move them to `VITE_*` variables.

The private `my-ai-memory` repository is documentation/memory only and must remain secret-free. Record secret names, project IDs, environment slugs, owners, and rotation procedures there only when useful; never record secret values, client secrets, recovery codes, or tokens.
