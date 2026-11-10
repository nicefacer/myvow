# CI/CD: from push to production

Two workflows carry every change from a push to production. This page is the
runbook: what each stage checks, what the owner has to set up once, and how
to release and roll back.

```
                 PUSH / PR                         .github/workflows/pipeline.yml
                     |
         +-----------+-----------+
         |           |           |
       LINT        UNIT       SECURITY
         |           |           |
         +-----------+-----------+
                     |
                INTEGRATION
                     |
             +-------+-------+
             |               |
            E2E          PERFORMANCE
             |               |
             +-------+-------+
                     |
             COMPLIANCE GATE          <- pull requests stop here
                     |
               BUILD & SIGN           <- main only from here
                     |
                  STAGING
- - - - - - - - - - -|- - - - - - - - - - - - - - - - - - - - - - - - - - - -
               FINAL APPROVAL                      .github/workflows/promote.yml
                     |                             (a person starts it)
                PRODUCTION
                     |
             MONITOR & ROLLBACK
```

## Branches

| Branch | What it is | Who moves it |
|---|---|---|
| `feature/*`, `fix/*`, `claude/*` | Work in progress | Developers |
| `main` | Everything that passed the pipeline. The only branch that deploys | Merged pull requests only |
| `staging` | Exactly what staging is running | The pipeline, after a healthy staging deploy |
| `production` | Exactly what production is running | The promote workflow, after a healthy release |

Nobody commits to `staging` or `production` by hand. They are pointers, so
`git log production..main` always answers "what is waiting to ship".

## The stages

| # | Stage | What blocks it | Tools |
|---|---|---|---|
| 1 | Lint & types | Any ESLint warning, any TypeScript error, a broken workflow file | ESLint, tsc, actionlint + shellcheck |
| 2 | Unit | Any failing unit suite (310 suites, no database) | Jest, coverage uploaded as an artifact |
| 3 | Security | A leaked secret anywhere in history; a high-severity Semgrep finding; a critical vulnerability in a production dependency, the Dockerfile or the Terraform | Gitleaks, Semgrep (TypeScript, Next.js, React, OWASP Top 10), npm audit, Trivy |
| 4 | Integration | Schema drift between migrations and schema.prisma; any failing integration suite against real Postgres + pgvector, including RLS as the restricted role | Prisma, Jest |
| 5 | E2E | Any public page that errors, any internal link that 4xx/5xxs, any uncaught script error after clicking every safe button, a broken visitor journey, missing title/description/canonical/share image | Playwright, desktop Chrome + Pixel 7 |
| 6 | Performance | Per page: TTFB > 800 ms, DOM ready > 2.5 s (key pages) / 4 s, load > 5 s, > 600 KB JS. Lighthouse: performance < 0.8, accessibility < 0.9, SEO < 0.95, LCP > 2.5 s, CLS > 0.1. Load: p95 > 300 ms health / 1.5 s pages, > 0.5% errors at 25 users | Playwright, Lighthouse CI, k6 |
| 7 | Compliance | A GPL/AGPL/SSPL/BUSL/non-commercial licence in production dependencies; a tracked .env or key file; markdown in public/; CODEOWNERS no longer covering money paths or release machinery; the db:push guard removed; training crawlers no longer disallowed; a card number or SSN in source | license-checker, Syft SBOM, `scripts/compliance-gate.sh` |
| 8 | Build & sign | Build failure; a critical vulnerability in the image; signature that does not verify | Docker Buildx, GHCR, Trivy, Cosign keyless (GitHub OIDC), SLSA provenance + SBOM attestations |
| 9 | Staging | Signature check on the host, migration failure, health check failing for 90 s (auto-rollback), smoke journeys failing, a ZAP baseline FAIL rule (CSP, clickjacking, HSTS) | `deploy/release/remote-deploy.sh`, Playwright, OWASP ZAP |
| 10 | Final approval | A person with write access must start "Promote to production" and type PRODUCTION. It only accepts a commit on main whose "Deploy to staging" passed | promote.yml |
| 11 | Production | Same as staging: signature, migrate, swap, health gate, auto-rollback | same script |
| 12 | Monitor & rollback | Three failed deep health checks in ten minutes, or the wrong release answering, rolls back to the previous image automatically | promote.yml |

Rules that hold across all of it:

- Production runs **the same signed image** staging ran, pulled by digest. It is never rebuilt.
- An image whose signature does not match this repository's pipeline on `main` is never started.
- Credentials are short-lived: the registry token is the job's own `GITHUB_TOKEN`, sent over SSH stdin and gone when the job ends. The SSH host key is pinned; there is no trust-on-first-use.
- Migrations are forward-only, so a rollback runs the previous code against the new schema. That is safe only because `docs/schema-changes.md` requires expand-then-contract migrations. A destructive migration is a manual release.

## One-time setup for the owner

### 1. GitHub plan (decides what can be *enforced*)

This repository is **private on GitHub Free**. On that plan GitHub does not
offer branch protection, rulesets or deployment environments for private
repositories (the API answers "Upgrade to GitHub Pro"). The pipeline is built
to work anyway: production needs a manual, confirmed run, and the pipeline
refuses anything that did not pass. What Free cannot do is *stop* someone with
write access from pushing straight to `main`.

**Recommended: GitHub Pro (individual) or Team (organisation).** Then:

1. Settings → Rules → Rulesets → New branch ruleset for `main`:
   require a pull request, 1 approval, code-owner review, resolved conversations;
   require status checks `Lint & types`, `Unit tests`, `Security scan`,
   `Integration tests`, `End-to-end (browser)`, `Performance`, `Compliance gate`;
   block force pushes and deletion; require signed commits if the team signs.
2. A second ruleset for `staging` and `production`: block force pushes and
   deletion, restrict updates, and add **GitHub Actions** to the bypass list
   so only the workflows can move them.
3. Settings → Environments → `production` → required reviewers (yourself plus
   one other). Add `environment: production` to the `production` job in
   promote.yml for a second approval on top of the confirmed run.

### 2. Repository variables (Settings → Secrets and variables → Actions → Variables)

| Variable | Example | Used by |
|---|---|---|
| `DEPLOY_ENABLED` | `true` | Turns the staging stage on. Leave unset until the host is ready |
| `STAGING_URL` | `https://staging.myvow.online` | Staging smoke tests and ZAP |
| `PRODUCTION_URL` | `https://myvow.online` | Monitor, IndexNow |
| `NEXT_PUBLIC_SITE_URL` | `https://myvow.online` | Image build (canonical URLs) |
| `NEXT_PUBLIC_APP_URL` | `https://myvow.online` | Image build |
| `GOOGLE_SITE_VERIFICATION` | code from Search Console | Image build (meta tag) |
| `BING_SITE_VERIFICATION` | code from Bing Webmaster Tools | Image build |
| `YANDEX_SITE_VERIFICATION` | optional | Image build |

### 3. Repository secrets

| Secret | What |
|---|---|
| `DEPLOY_HOST` | Contabo host name or IP |
| `DEPLOY_USER` | `deploy` |
| `DEPLOY_SSH_KEY` | Private key of an ed25519 key pair made only for this |
| `DEPLOY_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <host>`, checked against the host's real fingerprint |
| `INDEXNOW_KEY` | Any 32-character hex string; also set in `/etc/myvow/production.env` |

### 4. The Contabo host (once)

```bash
# as root
adduser --disabled-password deploy && usermod -aG docker deploy
install -d -o deploy -m 750 /opt/myvow /opt/myvow/staging /opt/myvow/production
install -d -m 750 -o root -g deploy /etc/myvow
# app secrets, from Azure Key Vault -- one file per environment, never in git
install -m 640 -o root -g deploy /dev/null /etc/myvow/staging.env
install -m 640 -o root -g deploy /dev/null /etc/myvow/production.env
# cosign, for signature verification before every start
curl -fsSLo /usr/local/bin/cosign https://github.com/sigstore/cosign/releases/latest/download/cosign-linux-amd64 && chmod +x /usr/local/bin/cosign
# the deploy key
install -d -o deploy -m 700 /home/deploy/.ssh && echo '<public key>' >> /home/deploy/.ssh/authorized_keys
```

Reverse proxy (nginx or Caddy): `myvow.online` → `127.0.0.1:3000`,
`staging.myvow.online` → `127.0.0.1:3100`. On staging, also send
`X-Robots-Tag: noindex, nofollow` and put it behind basic auth, so search
engines never index a second copy of the site.

Staging and production must use **separate databases** and separate secrets in
their env files. Staging must never hold real member data.

Then set `DEPLOY_ENABLED=true`, merge anything to `main`, and watch the run.

## Day to day

- **Ship a change:** branch, push, open a PR. The pipeline runs. Merge when green. `main` deploys to staging by itself.
- **Release to production:** Actions → Promote to production → Run workflow. Leave "release" blank to ship what staging runs, type `PRODUCTION`, run.
- **Roll back production:** same workflow, tick "rollback", type `PRODUCTION`. Or on the host: `bash /opt/myvow/remote-deploy.sh production --rollback`.
- **See what is waiting:** `git log --oneline origin/production..origin/main`.

## Known limits and next steps

- **Single host, single container per environment.** A release has a few seconds of restart, and there is no canary: health gates plus automatic rollback stand in for it. A second app container behind the proxy would give zero-downtime and real canaries.
- **Signed-in journeys** (client, coach, admin) are covered by integration suites, not browsers, until staging has seeded fixture accounts. Adding them is the next e2e task.
- **Production monitoring after the first ten minutes** is not wired yet. Recommended: Sentry for errors, an uptime monitor (Uptime Kuma on a second machine, or a hosted one) on `/api/health?deep=1`, and Grafana + Prometheus once traffic justifies it.
- **CodeQL** needs GitHub Advanced Security on private repositories, so SAST here is Semgrep. If the repository moves to Team with Code Security, add CodeQL alongside it.
- **First runs may need tuning.** Semgrep, Trivy, the licence policy and the Lighthouse thresholds have never been run against this codebase. A red first run is the pipeline finding something, not the pipeline being wrong -- fix the finding, or record a reviewed exception in the tool's own ignore file with the reason.
