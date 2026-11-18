# MyVow — Pre-Launch Checklist

**Purpose:** everything to do before and after deploying, up to opening the MVP
to real users. Work top to bottom. Nothing here runs automatically — each item
is a deliberate step.

**Last updated:** 2026-09-03. Owner: founder/CTO.

Legend: `[ ]` to do · commands are real npm scripts unless marked *(manual)* or
*(not built yet)*.

---

## Phase 0 — Before you deploy anything

### 0.1 Secrets and keys

- [ ] Fill in a production env from `.env.example`. Every value with a
  placeholder must be replaced. Pay special attention to the PHI block.
- [ ] Generate the production crypto material:
  ```bash
  npm run phi:keys
  ```
  This writes `PHI_KEK`, `WRAPPED_DEK`, `BLIND_INDEX_KEY`, `HASH_SALT` to
  `.env.production.local` (gitignored, mode 0600). **Transport only.**
- [ ] Copy those four into your secret manager, verify they are readable there,
  then **delete `.env.production.local`**.
- [ ] **Back up `PHI_KEK` and `WRAPPED_DEK` somewhere recoverable.** Losing them
  after the cutover (Phase 2) makes every PHI row permanently unreadable. They
  must stay a matched pair.
- [ ] Confirm `PHI_KEK`, `BLIND_INDEX_KEY`, and `HASH_SALT` are three DISTINCT
  values. The whole point of the split is defeated if any two match.
- [ ] Set the remaining production secrets in the secret manager:
  `DATABASE_URL` (production Postgres, not localhost:5433), `NEXTAUTH_SECRET`,
  `STRIPE_SECRET_KEY` (live key), `STRIPE_WEBHOOK_SECRET` (from the live
  endpoint, see 3.x), `OPENAI_API_KEY`, `CRON_SECRET`, `CAP_SECRET`, the Azure
  Blob Storage settings (`AZURE_STORAGE_ACCOUNT_NAME`,
  `AZURE_STORAGE_CONTAINER_NAME`, and `AZURE_STORAGE_ACCOUNT_KEY` unless the
  service principal from 1.2 is used; see 1.3), and SMTP. The old `S3_*`
  Contabo storage variables are no longer read; do not set them.
- [ ] **SMTP is launch-blocking.** Every sign-in ends with a six-digit code
  emailed to the member, so with `SMTP_HOST` unset nobody can reach any
  dashboard. Set all of `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and
  `EMAIL_FROM`, then sign in once end to end to prove a code actually arrives.
  Delivery fails loudly rather than silently when mail is not configured.
- [ ] **Reseed the AI-companion disclosure (v3). Required, and the database
  still says "passkey".** The text members read comes from the
  `disclosure_documents` table, not from `src/lib/disclosure-text.ts`. v3 was
  edited in place when the passkey was replaced by an emailed code, so the
  source says "you confirm it is you with a verification code" but any database
  seeded before that still tells members they will confirm with a passkey -- a
  mechanism this release deleted. `npm run disclosures:seed` does NOT fix an
  existing row (it only reports DRIFT and leaves it alone). For a database that
  already has v3: confirm `engagement_consents` is empty (the foreign key is
  `Restrict`, so the delete is refused otherwise), delete the AI_COMPANION
  ENGAGEMENT v3 row from `disclosure_documents`, then run
  `npm run disclosures:seed` and confirm it reports no DRIFT. A brand-new
  production database just needs the seed run once. If consents already exist
  against v3 by the time this is read, do not edit it: add a v4.
- [ ] **Reseed the Business Associate Agreement (v1) the same way.** Section 3
  of `src/lib/baa-text.ts` was edited in place to name the emailed verification
  code as the platform's second factor, and the pin in `baa-text.test.ts`
  moved with it. A database seeded earlier still holds the old sealed text and
  hash. Confirm `business_associate_agreements` is empty (a signature points
  at the hash), remove the sealed v1 row, and run `npm run disclosures:seed`.
  If any signature exists, do not edit: add a v2.
- [ ] Set `AUTH_CODE_PEPPER` to its own value, **distinct from `NEXTAUTH_SECRET`**.
  The code hashes fall back to `NEXTAUTH_SECRET` (and `src/lib/auth-code.ts`
  throws in production if neither is set), but a dedicated pepper means rotating
  the session secret does not invalidate every verification code in flight.
- [ ] **Never set `AUTH_CODE_DEV_ECHO` in production.** It prints verification
  codes to the server log and exists for local development only. The code
  already ignores it when `NODE_ENV === 'production'`, so this is defence in
  depth, not the only guard; keep it out of the production env anyway.
- [ ] **Decide `AUTH_TRUSTED_DEVICE_DAYS`.** It is the one lever on login
  friction: how many days a browser the member ticked "Remember this device"
  for may skip the emailed login code. **Unset, it defaults to 30 days of
  trust**, so leaving it alone is a policy decision made by accident. `0`
  switches device trust off entirely (a code on every sign-in, and the sign-in
  form stops offering the checkbox); a malformed value or one above 3650 falls
  back to 30 rather than to 0. The sign-in form states whatever this is set to,
  so no copy needs editing when it changes. A remembered browser only ever
  satisfies the login code, never the code that reopens counseling after a
  panic or a safety lock.
- [ ] **Do not set `SMS_PROVIDER_URL` or `SMS_PROVIDER_TOKEN` yet.** Setting the
  URL silently switches on the SMS leg in `src/lib/auth-code-delivery.ts`, which
  is untested against a real provider, has no timeout, and **posts the
  plaintext verification code to that URL**. Leave both unset until the SMS leg
  is built, reviewed and given a timeout; email is the only channel until then.

### 0.2 Legal / policy pages

- [ ] Set the `NEXT_PUBLIC_LEGAL_*` and `NEXT_PUBLIC_*_CONTACT_EMAIL` vars.
  Until they are set, `/privacy`, `/terms` and `/refund` show a "not yet
  finalised" banner and are not launch-ready.

### 0.3 Green build

- [ ] `npm run typecheck` — clean.
- [ ] `npm run test:db:reset && npx jest --runInBand` — all green.
  (Use `--runInBand`; the integration suites share `myvow_test` and flake under
  parallel workers. A parallel `npx jest` may show one analytics failure —
  re-run serially to confirm it is only the known shared-DB race.)
- [ ] `npm run build` — succeeds (produces the `standalone` server for Contabo).

---

## Phase 1 — Deploy (Spec 3: Contabo + Azure) *(not built yet)*

> Spec 3 — dropping Vercel for a Contabo host plus the Azure Key Vault — is
> scoped but not yet implemented. The Terraform in `infra/keyvault/` is written
> and validated but **never applied**. The items below are the intended
> sequence; treat them as the plan for that work, not as ready-to-run steps.

### 1.1 Contabo host

- [ ] Provision the Contabo VPS; note its **static egress IP** (the Key Vault
  firewall needs it — this is why the app must leave Vercel's rotating IPs).
- [ ] Deploy the app (the repo's `Dockerfile` builds the Next `standalone`
  server). Set `NODE_ENV=production`.
- [ ] Install and enable the systemd timers in `deploy/systemd/` (see its
  README). `vercel.json` is gone, and nothing else schedules these routes.
  Every cron route needs one, and `__tests__/cron-schedules.test.ts` fails if
  a route has no timer:
  - `POST /api/cron/release-escrow`: hourly, on the hour. If it never runs,
    escrow is never auto-released and counselors go unpaid.
  - `POST /api/cron/dispute-deadlines`: hourly, at ten past. Escalates a claim
    whose 48 hours has run out to a named reviewer, and moves no money (the
    claim state table gives SYSTEM no edge to RESOLVED). If it never runs, a
    claim whose deadline passed waits for ever on somebody who has stopped
    answering, with the buyer's money frozen and the seller unpaid.
  - `POST /api/cron/sermon-jobs`: every 2 minutes. If it never runs, uploaded
    sermons stay queued forever, and Azure-pipeline sermons waiting on the
    scripture check never become READY.
  - `POST /api/cron/knowledge-jobs`: every 2 minutes, on odd minutes. The
    contributed corpus's own queue (`docs/knowledge-acquisition.md`), separate
    from sermon-jobs so one runner can never reach both. If it never runs,
    accepted contributions stay queued and the contributor watches a timeline
    that has stopped moving.
  - `POST /api/cron/church-metrics`: daily at 00:30 UTC. If it never runs,
    church dashboard history stops.
  - `POST /api/cron/media-cleanup`: daily at 03:15 UTC. If it never runs,
    abandoned course-media uploads accumulate in object storage.
  - `POST /api/cron/course-ai-jobs`: every minute. If it never runs, an AI
    course build or review interrupted by a restart never finishes.
  - `POST /api/cron/friday-settlement`: weekly, Friday 13:30 UTC. If it never
    runs, authorised seller withdrawals are never transferred and no seller is
    paid.
  - `POST /api/cron/dormant-balances`: daily, 04:20 UTC. If it never runs,
    dormant seller balances are never noticed or queued, so a balance below
    the withdrawal minimum that nobody asks for stays unreachable (the other
    two routes out, account closure and an admin-initiated payout, still work).
  - `POST /api/cron/payout-verification`: hourly at :10. Re-runs the automatic
    Stripe check on every withdrawal still waiting for it. If it never runs, a
    request whose check hit a Stripe outage stays unverified, so no
    administrator can authorise it and the seller's debited balance waits a
    week; a payout queued by the dormancy sweep is never checked at all.
  - `POST /api/cron/coach-product-payouts`: hourly at :40. If it never runs,
    unanswered deliveries are never accepted and coaches are never paid for
    product sales or course sales (it credits the wallet for both).
  Each timer calls its route with the `CRON_SECRET` bearer token, read from
  `/etc/myvow/cron.env` (root, 0600). Set `CRON_SECRET` in the app too: while
  it is empty every route answers 401. Then check with
  `systemctl list-timers 'myvow-cron-*'`, start each `.service` once, and
  confirm `HTTP 200` in `journalctl -u 'myvow-cron-*'`.
- [ ] Configure object storage for course media (Slice 9). Any S3-compatible
  bucket (AWS S3, Supabase Storage S3 endpoint, Cloudflare R2). Set
  `OBJECT_STORE_BUCKET`, `OBJECT_STORE_REGION`, `OBJECT_STORE_ACCESS_KEY_ID`,
  `OBJECT_STORE_SECRET_ACCESS_KEY`, and for non-AWS providers
  `OBJECT_STORE_ENDPOINT` (https) and `OBJECT_STORE_FORCE_PATH_STYLE=true`
  where the provider needs it. The bucket must be PRIVATE (reads go through
  short-lived presigned URLs) and its CORS policy must allow `PUT` with the
  `Content-Type` header from the app's origin, because browsers upload
  straight to storage. The CSP picks up the storage origin from these same
  variables. Optional tuning: `MEDIA_MAX_COURSE_IMAGE_BYTES`,
  `MEDIA_MAX_COURSE_VIDEO_BYTES`, `MEDIA_MAX_COURSE_FILE_BYTES`,
  `COURSE_EXPORT_MAX_MEDIA_BYTES`, `COURSE_MAX_PRICE_CENTS`,
  `NEXT_PUBLIC_COURSE_CURRENCIES` (comma-separated, default `USD`).
- [ ] Course AI (Slice 10) uses the existing `TOGETHER_API_KEY`; without it the
  AI buttons answer "not available" and nothing else changes. Optional daily
  per-coach limits: `COURSE_AI_DAILY_BUILDS` (5), `COURSE_AI_DAILY_REVIEWS`
  (20), `COURSE_AI_DAILY_ACTIONS` (200). Reading-level targets:
  `COURSE_READING_GRADE_GENERAL` (8), `COURSE_READING_GRADE_PROFESSIONAL` (14).
- [ ] Coach course sales (Slice 11): add `checkout.session.async_payment_succeeded`
  and `checkout.session.expired` to the Stripe webhook's events (alongside
  `checkout.session.completed`). `COURSE_PAYOUT_HOLD_DAYS` is retired: a new
  sale has no hold on it and its wallet entry clears after
  `MONEY_SERVICE_CLEARING_DAYS` (3); only a sale made before the wallet took
  over still waits out the hold it was sold under. Run a test-mode purchase,
  run `coach-product-payouts` once, and confirm a `COURSE_EARNING` entry lands
  in the coach's wallet (no transfer to a connected account) and that a refund
  takes it back.
- [ ] Point DNS + TLS at the host (the app sets HSTS; a CAA record is the
  operative pinning control).

### 1.2 Azure Key Vault

- [ ] Create the Azure subscription and Entra tenant.
- [ ] Issue the service-principal **client certificate**; place the `.pem` on
  the Contabo host at the path you will set in `AZURE_CLIENT_CERTIFICATE_PATH`.
- [ ] In `infra/keyvault/`, set the Terraform variables: `resource_group_name`,
  `contabo_egress_cidr` (the static IP from 1.1, as a /32), `app_sp_object_id`,
  `log_analytics_workspace_id`. Then `terraform init && terraform apply`.
  (Note: with default-deny networking, `apply` needs data-plane reachability to
  create the key, and RBAC role propagation can lag — run from an allowed host.)
- [ ] Switch the app to the vault by setting, in the secret manager:
  `PHI_KEK_PROVIDER=azure`, `PHI_KEK_AZURE_KEY_ID`, `AZURE_TENANT_ID`,
  `AZURE_CLIENT_ID`, `AZURE_CLIENT_CERTIFICATE_PATH`. No code change.
- [ ] **Re-wrap the DEK under the Azure KEK** and update `WRAPPED_DEK` (the
  env-provider envelope was wrapped by `PHI_KEK`, not the vault key). Verify the
  app boots and can decrypt a known row before proceeding.

### 1.3 Azure Blob Storage (sermon audio)

See `docs/sermon-ingestion.md`, "Storage". Not yet in `infra/`; created by hand
until it is.

- [ ] Create a StorageV2 account with `allowBlobPublicAccess = false`, HTTPS
  only, minimum TLS 1.2. Create one container (for example `sermons`) with
  public access **off**. The app refuses a public container at first use.
- [ ] Credential for the Contabo app (Managed Identity does not work there):
  preferably the 1.2 service principal, granted **Storage Blob Data
  Contributor on that container** and **Storage Blob Delegator** on the
  account (for signed URLs); then set `allowSharedKeyAccess = false`.
  Otherwise set `AZURE_STORAGE_ACCOUNT_KEY` and keep it in the secret manager.
- [ ] Set `AZURE_STORAGE_ACCOUNT_NAME` and `AZURE_STORAGE_CONTAINER_NAME` in the
  app, run `sudo systemctl start myvow-cron-sermon-jobs.service`, and upload
  one short audio sermon; it should reach READY.
- [ ] Leave `SERMON_AUDIO_PIPELINE=in-app` unless the Azure Function is
  deployed. To use it: deploy `azure_functions/` (pinned requirements), set
  its settings, create the `sermon_ingest` database role and firewall rule,
  create the Event Grid subscription (BlobCreated, subject prefix
  `/blobServices/default/containers/<container>/blobs/churches/`), set the
  same `AZURE_FUNCTION_WEBHOOK_SECRET` (32+ characters) in both, and only then
  set `SERMON_AUDIO_PIPELINE=azure-functions` in the app. All of it is in
  `docs/sermon-ingestion.md`, "The Azure Functions pipeline".
- [ ] Run the migrations (`20260916230000_webhook_nonces`,
  `20260916230100_sermon_storage_key_layout`) with the release. No sermon
  object was ever stored in Contabo, so there is nothing to copy.

---

## Phase 2 — Database and PHI cutover (production data)

Do this once, against production, after the app is deployed but before real
users exist.

- [ ] Apply migrations to the production database (use `prisma migrate diff` +
  `prisma migrate deploy`; **not** `migrate dev`, which fails non-interactively
  and is dev-only).
- [ ] Seed reference data as needed: `npm run disclosures:seed`,
  `npm run courses:seed`, and any `*:backfill` scripts relevant to your data.
- [ ] **Seed the scripture corpus:** `npm run scripture:seed`. Expect
  `Done. 31098 verses in WEB.` (31,103 lines minus five textual-critical
  omissions). **Without it the citation guardrail cannot check quoted wording**
  — the allowlist still blocks unretrieved citations, but every wording check
  silently declines to judge. Verify with
  `SELECT count(*) FROM scripture_verses;` → 31098.
- [ ] **Run the envelope cutover** — re-seals existing PHI under the DEK:
  ```bash
  ENCRYPTION_KEY_OLD=<the previous static ENCRYPTION_KEY> npm run phi:cutover
  ```
  - It runs PASS 1 (verify every row decrypts with the old key, write nothing)
    then PASS 2 (re-seal, in one transaction). It **aborts and writes nothing**
    if any row cannot be read with the old key — that abort means real data
    arrived and you need a dual-read migration, not a clean cutover. Stop and
    reassess if it aborts.
  - Confirm `PHI_KEK`/`WRAPPED_DEK` are backed up (Phase 0) BEFORE running this.
- [ ] `npm run phi:verify` — confirms the cutover landed.
- [ ] Remove `ENCRYPTION_KEY` / `ENCRYPTION_KEY_OLD` from the environment once
  verified; the live app no longer reads them.

---

## Phase 3 — Payments verification (Stripe, live-mode gate)

The escrow/Connect code has **never been run against a real Stripe account** —
this repo has no credentials, and `src/lib/escrow/stripe-gateway.ts` carries a
standing warning to that effect. Do not open payments to users until this
passes.

- [ ] Complete Stripe **live-mode** onboarding; enable **Connect** on the
  account. Set the live `STRIPE_SECRET_KEY`.
- [ ] **Create the two MyVow AI recurring Prices** in Stripe (monthly, one per
  tier) and set `STRIPE_PRICE_STANDER` / `STRIPE_PRICE_MIRACLE` in the secret
  manager. The AI checkout route fails loudly (`priceIdForTier` throws) if
  either is unset, so a paid AI tier cannot be purchased until these exist.
  Set their amounts to the display prices in `PLAN_PRICE`
  (`src/lib/pricing.ts`): **$19.99** and **$49.99** a month. The site shows
  those figures everywhere; Stripe is what actually charges.
- [ ] **Create the two church plan recurring Prices** (monthly): Community
  **$199** and Impact **$399**, matching `CHURCH_TIERS`. Set
  `STRIPE_PRICE_CHURCH_COMMUNITY` / `STRIPE_PRICE_CHURCH_IMPACT`. Enterprise is
  not sold online. Church checkout fails loudly if either is unset.
- [ ] **Turn on the Stripe customer portal** (Settings → Billing → Customer
  portal): allow card updates, invoice history, cancellation, and switching
  between the two church Prices. The church dashboard's *Manage billing*
  button opens it.
- [ ] Apply the `20261101120000_church_billing` migration (`npx prisma migrate
  deploy`); it adds the church billing columns and their CHECK constraint.
- [ ] Create the live webhook endpoint pointing at `POST /api/webhooks/stripe`
  and set `STRIPE_WEBHOOK_SECRET` from it. Subscribe at minimum to:
  `checkout.session.completed`, `invoice.payment_succeeded`,
  `invoice.payment_failed`, `customer.subscription.updated` (church plan
  switches), `customer.subscription.deleted`,
  `charge.dispute.created`, **`charge.dispute.funds_withdrawn`**,
  **`charge.dispute.funds_reinstated`**, **`charge.dispute.closed`**, and
  **`account.updated`** (without this last one, counselor payout onboarding
  never completes and no booking can be taken).
- [ ] **All four dispute events, not just `created`.** Stripe never sends an
  event the endpoint is not subscribed to, and every money consequence of a
  chargeback hangs off the other three, so `created` on its own makes the whole
  feature inert: no seller is ever debited and MyVow silently bears every loss
  that spec A2 puts on the seller. The split matters in both directions:
  - `funds_withdrawn` is when the card network has actually taken the money, and
    is the only event that debits the selling coach, course coach or shop
    seller, or freezes a counseling escrow so it cannot still pay out.
  - `funds_reinstated` and `closed` are **what give a seller their money back**
    on a dispute MyVow wins. Subscribing `funds_withdrawn` without them fails
    asymmetrically and in the worst direction: sellers are debited, and a
    dispute MyVow wins never returns a penny of it.
  - `created` moves no money by itself and is kept for the record (and for a
    counseling escrow already released, which it still marks).
  After going live, confirm in the Stripe dashboard that all four are on the
  endpoint, and that a test dispute's `funds_withdrawn` produced a `CHARGEBACK`
  ledger entry.
- [ ] **Test-mode end-to-end run** *(manual, in Stripe test mode first)*:
  1. A counselor completes Express onboarding → confirm `account.updated`
     fires and the counselor's `payoutsEnabled` flips true.
  2. A client books a session → checkout completes → escrow moves to `HELD`.
  3. Both parties complete → the hourly release transfers the counselor's share
     into a **test connected account**.
  4. A refund and a chargeback path each record correctly.
- [ ] Confirm the checkout page, the **receipt email**, and the Stripe charge
  record all show only neutral labels ("MyVow session", etc.) — never a
  counselor's service title. (This is enforced in code; verify it visually once
  against a real Stripe receipt.)
- [ ] Confirm the card **statement descriptor** on the Stripe account is set to
  something neutral (the app sets a suffix; the account prefix is yours).
- [ ] Only after all the above pass in test mode: repeat one live-mode booking
  with a real card and a real (your own) connected account, then refund it.

### 3.1 The money policy settings

Every threshold, window and percentage the money system enforces is an
env-backed accessor with a documented default and a validated range, so the
whole published policy can be read in one place and nothing is hardcoded at a
call site. `.env*` is gitignored, so this is the tracked list; each one falls
back to its default when unset or out of range, because a money control that
refuses to load is worse than one running its published figure.

| Setting | Default | Range | What it decides |
|---|---|---|---|
| `MONEY_SERVICE_CLEARING_DAYS` | 3 | 0-90 | Days a service, session or course earning waits before it can be withdrawn |
| `MONEY_DIGITAL_CLEARING_DAYS` | 0 | 0-90 | The same for a digital shop sale |
| `MONEY_WINDOW_OPEN_DAY` / `_HOUR` | `THU` / 16 | day name / 0-23 | When the withdrawal window opens, in America/New_York. **This instant is also the weekly refund cutoff.** |
| `MONEY_WINDOW_CLOSE_DAY` / `_HOUR` | `FRI` / 8 | day name / 0-23 | When it shuts. **The close day is the day refunds and payouts are sent.** |
| `MONEY_REFUND_RUN_HOUR` | 9 | 0-23 | The hour a queued refund is promised for on the sending day (the timer itself fires 13:30 UTC) |
| `SHOP_MIN_WITHDRAWAL_CENTS` | 10000 | cents | Smallest withdrawal a seller may request |
| `MONEY_FRIDAY_RUN_LIMIT` | 100 | count | Most payouts one Friday run transfers |
| `MONEY_REFUND_BAND_FLOOR_BPS` | 3000 | 0-10000 | Least a buyer is refunded on attended work |
| `MONEY_REFUND_BAND_CEILING_BPS` | 8000 | 0-10000 | Most they are refunded (so the seller keeps 70% down to 20%) |
| `MONEY_DISPUTE_FEE_CENTS` | 1500 | 0-10000 | The processor's dispute fee, which the seller bears with the pulled amount |
| `MONEY_DIGITAL_REFUND_HOURS` | 7 | 0-720 | How long a digital product stays refundable |
| `MONEY_REFUND_POLICY_EFFECTIVE_AT` | `2026-11-01T04:00:00Z` | ISO instant | When the revised refund policy starts binding purchases |

- [ ] Set `MONEY_DISPUTE_FEE_CENTS` to the fee your Stripe account is actually
  charged. It is wrong in one direction or the other on every account but a US
  one, and the seller is debited it, so a stale figure takes money from a coach
  that MyVow was never charged.
- [ ] Decide `MONEY_REFUND_POLICY_EFFECTIVE_AT` **before the default passes**.
  Purchases made before it keep the terms published at the time, including the
  14-day cooling-off period the live page promised for digital products, so
  moving the date backwards changes the terms of completed sales. Do not.
- [ ] Send the 30-day notice to active subscribers that section 19 of the
  refund policy promises, before the effective date.
- [ ] Have the refund policy page and the conduct list in the terms reviewed by
  a lawyer, particularly the transaction-fee retention on a full refund and the
  supersession of the 14-day promise.
- [ ] Confirm `/refund` renders the figures you intend: every percentage, hour
  and day on that page is read from the settings above, so a change here is
  published without a code change.

---

## Phase 4 — Launch readiness

- [ ] Point the CI to run `terraform -chdir=infra/keyvault validate` (it is not
  validated locally — Terraform isn't installed in the dev environment).
- [ ] Verify Key Vault **audit logging** is flowing to Log Analytics
  (HIPAA §164.312(b)).
- [ ] Confirm the escrow release cron is actually firing in production (check
  the route's `{considered, released, failed}` response in logs).
- [ ] Smoke-test auth (password + emailed code), a booking, an AI chat, and a sermon
  upload against production.
- [ ] Confirm backups: production Postgres, and the KEK/DEK material.

---

## Known follow-ups (not launch blockers, but track them)

- [ ] **No pruning job for `auth_codes` or `trusted_devices`.** Consumed and
  expired verification codes, and expired or revoked trusted-device rows, are
  never deleted. Correctness does not depend on it (every read filters by
  expiry), so this is table growth, not a security gap; add a scheduled delete
  of rows past their expiry (plus a short retention for audit) before volume
  makes it matter.

- [x] ~~STANDER/MIRACLE chat subscription is a stub.~~ **Done** — the checkout
  route now creates a real Stripe subscription session, the tier is granted only
  by the signed webhook, and the unauthenticated `covenant-payment` free-tier
  grant was deleted. Operator step moved to Phase 3 (create the two Stripe
  Prices). Follow-up left: a mid-period STANDER↔MIRACLE switch is
  cancel-then-resubscribe (no proration), and concurrent double-checkout has a
  small TOCTOU window the 409 guard doesn't close — acceptable for MVP.
- [ ] **Admin payroll page reads a non-existent `createdAt`.**
  `src/app/admin/staff/../admin/payroll/page.tsx` filters/renders
  `record.createdAt`, but `PayrollRecord` has no such column, so the
  "Records This Month" count and Date column are always wrong. Pre-existing;
  small fix, separate from the encryption work.
- [x] ~~Test-DB isolation~~ — done. jest is serial (`maxWorkers:1`) and the
  analytics aggregator truncates in its `beforeAll`; suite is stable at 429/429.
- [x] ~~Payroll on the versioned crypto path~~ — done. `Staff.taxInfo`/
  `bankAccount` and `PayrollRecord.deductions` are now versioned `Bytes` sealed
  via `sealJson`; the write routes require ADMIN and GET omits the fields.
- [x] ~~Duplicate PrismaClient~~ — done. All 39 per-file clients now use the
  shared singleton.
- [x] ~~Unverified scripture citations~~ — done. ChatRestore's
  `scripture_references` is constrained at generation time to the citations
  retrieval actually supplied that turn, and every string field is scanned and
  verified against a seeded public-domain corpus (WEB) **before the response
  is sent** — the route generates the full object, verifies and sanitises it,
  and only then returns it, so nothing unverified reaches the user. Violations
  are logged as firewall events and stripped from the stored turn. `/api/chat`
  is retired; `/api/chatrestore/chat` is the only chat path.
- [ ] **Licensed translations (NIV/ESV/NASB/NKJV)** — deferred to v2. Needs
  agreements with Biblica, Crossway, the Lockman Foundation and Thomas Nelson.
  `ScriptureVerse.licenseNote` is per row, so a licensed translation seeds
  alongside WEB with no migration. Until then, never paste their wording into
  templates — `covenant-plan-scripture.test.ts` fails if you do.
- [ ] **Live DB drift on `User.subjectId`.** The dev database carries a
  `gen_random_uuid()` default that migration `20260831150000_align_db_push_drift`
  already dropped; something reintroduced it outside the migration history.
  `npm run db:check` cannot see it (it replays history into a shadow DB and
  never inspects the live one). Check production for the same drift before
  launch. Pre-existing; found while authoring the scripture migration.

---

*This checklist reflects the state after Spec 1 (Stripe hardening) and Spec 2
(envelope encryption) merged to main. Spec 3 (Contabo + Azure deployment) is
Phase 1 above and is not yet implemented.*

### Automatic logoff — §164.312(a)(2)(iii)

Addressable, and implemented rather than waived. Sessions carry a 12-hour
`maxAge` with a 1-hour `updateAge` (`src/lib/auth.ts`), so an idle session
expires within a working day while an active one slides forward. Before this,
`session: { strategy: 'jwt' }` carried no `maxAge` at all, which meant
NextAuth's 30-day default and no idle expiry on sessions that reach PHI.

Twelve hours was chosen over a shorter window because the product is used in
crisis, and signing someone out mid-disclosure is its own harm.

The panic control (`PanicAnchor`) is deliberately **not** a logoff: it suspends
the conversation and swaps the view while leaving authentication intact.
Re-opening counseling content requires a fresh verification code (`src/lib/reentry.ts`). No
statute requires a user-initiated panic control to terminate a session, and
terminating one would cost the user their place in a conversation they may need
to return to.

### Disclosure text — counsel review (LAUNCH BLOCKER)

`src/lib/disclosure-text.ts` says it plainly at the top: the bodies are a
good-faith draft, not counsel-approved copy. Nothing in this repository can
discharge that. It is listed here so it is tracked rather than assumed.

Three documents are seeded and must each be reviewed:

- [ ] `CLINICAL_DISCLOSURE_V1` — asserts HIPAA coverage, mandated-reporter
      duties, that clergy-penitent privilege does **not** attach, and that
      records may be subpoenaed.
- [ ] `PASTORAL_DISCLOSURE_V1` — asserts that privilege *may* apply and
      refuses to guarantee it, that HIPAA does not cover the engagement, and
      that mandatory reporting still applies.
- [ ] `AI_COMPANION_DISCLOSURE_V1` — asserts no patient-therapist
      relationship, no diagnosis or treatment, the clinical/pastoral
      separation, and that the app is not an emergency service.

Two claims deserve specific attention because they vary by state and are the
ones most likely to be wrong somewhere: **clergy-penitent privilege** and the
scope of **mandated reporting**. Both differ materially across jurisdictions,
and both are stated in the text as though settled.

**How to revise.** Never edit a seeded body. A recorded consent points at the
SHA-256 of exactly what the user read, and `recordConsent` throws if a stored
body no longer matches its hash. Revising means adding a `_V2` constant, adding
it to `scripts/seed-disclosures.ts`, and re-running `npm run disclosures:seed`.
Seeding a v2 mints a new document id, and `hasActivePlatformConsent` keys on
that id, so every user is asked to acknowledge again automatically.

**Verify the seals before launch:** every seeded body must still hash to its
stored `contentHash`. `npm test` covers the constants; the database copies are
checked by the drift warning in `npm run disclosures:seed`.
