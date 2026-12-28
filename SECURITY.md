# Security policy

## Supported versions

| version | supported |
| --- | --- |
| `v1.2.x` (latest release, `main`) | ✅ security fixes land here and in the next release |
| `v1.1.x` and older | ❌ please upgrade; older tags receive no fixes |

The game is a static client plus a Cloudflare Worker with D1. The hosted instances are:

- client (GitHub Pages): https://diaryofagianna.github.io/zodiacludo/
- multiplayer Worker: https://zodiac-ludo-worker.diaryofagianna.workers.dev

## Reporting a vulnerability

**Please do not report security problems in a public GitHub issue, discussion or pull request.**

1. Preferred: use GitHub private vulnerability reporting — open the repository's **Security** tab and choose **Report a vulnerability** (https://github.com/diaryofagianna/zodiacludo/security/advisories/new).
2. If private reporting is unavailable, email **diaryofagianna@gmail.com** with `security` in the subject.

Please include:

- what you found and where (component, URL or file, version or commit);
- steps to reproduce, or a proof of concept if you have one;
- the impact you believe it has;
- any suggested fix or mitigation.

**Never send live secrets or other people's data:** no resume tokens (`zl_resume`), refresh tokens (`zl_refresh`), access tokens, OIDC secrets, or other players' chat, account or match data. Redact them or describe the shape of the value instead.

## What to expect

- We aim to acknowledge a report within **7 days** and give an initial assessment (valid / needs more info / out of scope) shortly after.
- We will keep you updated while we work on a fix and tell you when it is deployed.
- We ask for coordinated disclosure: please give us up to **90 days** from the report (or until a fix is released, whichever comes first) before publishing details.
- We are happy to credit you in the release notes or advisory unless you prefer otherwise.

## Scope

**In scope**

- the client at the URL above and its source in this repository (rules engine fairness, dice / PRNG seeding, state and replay integrity);
- the Worker and Durable Object: HTTP/WebSocket routes, protocol v2 envelope and `seq` guards, origin allowlist, CSP and security headers, rate limiting, room ownership and seat takeover, resume/refresh/access token handling, OAuth/OIDC (PKCE, `state`, `nonce`), D1 queries and migrations, chat and report handling, replay access control, kill-switch flags;
- CI and repository hygiene: leaked secrets or credentials in commits, workflows, artifacts or reports.

**Out of scope**

- cheating in your own local or bot game by editing your browser storage or client code — client-side state is yours to change;
- attacks that need a compromised device, browser extension or rooted OS;
- vulnerabilities in third-party services and providers (Cloudflare, Google, Apple) — report those to the provider;
- plain missing-hardening reports ("header X would be nice") without a demonstrable impact;
- automated scanner output without a proof of concept;
- volumetric denial of service against the free-tier Worker — but a bypass of the rate limiter or of the origin checks **is** in scope;
- social engineering of the maintainer.

## Safe harbour

We consider good-faith security research welcome and will not pursue legal action for it, provided you:

- test only against your own rooms and accounts (or a local instance) and do not access, modify or delete other people's data;
- do not degrade or deny service to other players;
- stop and report as soon as you find a way to access data that is not yours, and do not download or share it;
- give us a reasonable window to fix the issue before publishing.

## More context

- threat model, retention and privacy rules: [`docs/40-security-fair-play-privacy.md`](./docs/40-security-fair-play-privacy.md);
- what data is stored, where, for how long and how to delete it: [privacy policy](./docs/privacy-policy.md);
- production runbooks and rollback: [`docs/41-operations-delivery.md`](./docs/41-operations-delivery.md);
- how OIDC secrets are stored and synced to the Worker: [`docs/62-infisical-secrets.md`](./docs/62-infisical-secrets.md).
