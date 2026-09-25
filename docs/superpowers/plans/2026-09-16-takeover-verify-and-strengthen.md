# Takeover: Verify and Strengthen the Paused Agent's Work

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Take ownership of a paused agent's uncommitted work, keep everything it built, fix every defect found in verification, restore the dev database it reset, and finish the remaining original scope.

**Architecture:** Nothing the other agent wrote is deleted. Each piece is either kept as verified, or corrected in place so it no longer contradicts a decision the user made, a contract counselors accepted, or the system it sits beside. Full findings with evidence are in `.superpowers/sdd/progress.md` under "TAKEOVER 2026-09-16"; each task below cites its finding letter.

**Tech Stack:** Next.js App Router, Prisma 5, PostgreSQL (Docker `myvow-pg`, localhost:5433), Zod 3, Jest 29 (`maxWorkers: 1`), Python 3 (`rag_backend/` only).

## Global Constraints

- **Do not delete the other agent's work.** Correct it. If something genuinely cannot be made correct, stop and report rather than removing it.
- **The BAA breach-reporting window is FIVE (5) BUSINESS DAYS.** The user's explicit decision. Not 24 hours.
- **Production-ready. No placeholders, no TODOs, no dead buttons, no invented numbers.** A value shown to a user must come from data, or the UI must say plainly that it is unavailable.
- **The NPP is scoped to the clinical lane only**, by the user's choice. There must be exactly one Notice of Privacy Practices, the sealed one.
- **The scripture corpus is the World English Bible (public domain) only**, by the user's choice. ESV, NIV, NASB and NKJV are copyrighted and are not in the corpus.
- **The platform take-rate counselors formally accept is 17%, merchant fees included** (`src/lib/coach-marketplace.ts`, `src/lib/escrow/money.ts` `DEFAULT_PLATFORM_FEE_BPS = 1700`). Money is integer minor units and integer basis points. Never floats.
- **Pseudonymity:** identity is never stored beside clinical or engagement data. Use `User.subjectId`, never `User.id`, in anything church-facing or analytic.
- **Small-cell suppression:** any per-church aggregate shown to a church goes through `src/lib/analytics/suppression.ts` (floor 11).
- **Never edit a sealed disclosure body that anyone has acknowledged or signed.** All current counts are zero (the dev DB was reset), so in-place edits to BAA v1 and AI-companion v3 are permitted — re-pin the hash and re-seed.
- **Migrations:** follow `docs/schema-changes.md`. No `SHADOW_DATABASE_URL` exists; build `$ADMIN_URL`/`$SHADOW_URL` from `DATABASE_URL`. Always `--from-migrations`. **Strip `DROP INDEX "sermon_chunks_embedding_idx";` from every diff.** Run `npm run db:check`.
- **Every new model classified** in `src/lib/residency/classification.ts`.
- **Plain ASCII in every source file.** Backslash-u escapes are ALSO transliterated in this repo. Build special characters at runtime (`String.fromCharCode`, Postgres `chr()`). Verify by codepoint count, never byte count.
- **There is no dev server.** Do not start one. `npm run lint` cannot run here; use `npm run typecheck`.
- Stage only files you change. Never `git add -A`.
- Commit messages end with a blank line then `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.

---

### Task 1: Repair the migration and the dev database (findings E, K)

**Files:** `prisma/migrations/20260915183425_add_b2b_analytics/migration.sql`, `prisma/schema.prisma` (`ChurchMemberProxy`, `ChurchDashboardMetric`, `Church`), `src/lib/residency/classification.ts`, tests.

- [ ] Strip `DROP INDEX "sermon_chunks_embedding_idx";` from the B2B migration. Recreate the index in `byhigm` exactly as the original sermon migration defines it (find it under `prisma/migrations/`). Update that migration's `_prisma_migrations` checksum.
- [ ] `ChurchMemberProxy.globalUserId` stores the real `User.id` beside a `churchId`. Make it pseudonymous: it must hold `User.subjectId`. Replace the global `@unique` (one church per member) with a composite unique on church + subject. Before finishing, compare it against the existing `ChurchMembership` model and state in the report exactly what `ChurchMemberProxy` does that `ChurchMembership` does not; if the answer is "nothing", say so plainly rather than inventing a purpose.
- [ ] Classify `ChurchMemberProxy` and `ChurchDashboardMetric` per the file's own rule.
- [ ] Restore reference data in `byhigm`: `npm run scripture:seed` (expect 31,098 verses). Do NOT run `disclosures:seed` yet — Task 2 changes the bodies first.
- [ ] `npm run db:check`, `npm run test:db:reset`, full `npx jest`, typecheck.

### Task 2: Correct the sealed legal text (findings A, C)

**Files:** `src/lib/baa-text.ts`, `__tests__/baa-text.test.ts`, `src/lib/disclosure-text.ts`, `__tests__/consent.test.ts`, `scripts/seed-disclosures.ts`.

- [ ] BAA: restore **five (5) business days**, and assert it in the test. Keep the other agent's Recitals, the "assertive mitigative actions" sentence, and "destroy or anonymize".
- [ ] BAA safeguards: the pasted row-level AES-256 / TLS 1.3 / mandatory MFA / immutable-audit lines describe what MyVow's platform does, but are written as obligations on the business associate, who in this document is an individual therapist and could not meet them on a personal device. Restructure so the platform's controls are stated as the platform's, and the business associate's obligations are ones an individual clinician can actually satisfy. Do not change which party is the covered entity — that question is with counsel.
- [ ] AI-companion disclosure v3: remove the false "Counsel-approved" claim. Fix "require execution of a BAA" (the member signs nothing of the kind). Clergy-penitent privilege is governed by state law, not church guidelines. State that pastors and clergy are mandated reporters in many states, so a member does not disclose abuse believing it confidential. Restore the crisis footer with real numbers — reuse the existing `CRISIS_FOOTER` in that file. Rewrite in the house register used by v1/v2: plain, second person, no all-caps.
- [ ] Hash-pin BAA v1 and disclosure v3 in tests. Add a registry-style guard so v3 cannot drift unnoticed.
- [ ] Then `npm run disclosures:seed`; confirm seven rows and that stored hashes equal the pins.

### Task 3: One prompt, one notice (findings B, D)

**Files:** `src/lib/ai-prompt-config.ts`, `src/app/(main)/npp/page.tsx`, `src/lib/reviews/priority.ts`, tests.

- [ ] Restore the two dropped rules to `system_instruction`, in gender-neutral form: do not speak for God; do not promise restoration when a spouse is unwilling.
- [ ] `supported_translations` must state the truth: `['WEB']`. Nothing may tell the model to quote a copyrighted translation.
- [ ] The prompt now instructs `human_escalation.category = 'TRIGGER_EMERGENCY_SCREEN'` and `'PROMPT_MARKETPLACE_MATCHING'`. Confirm `priorityFor` maps `TRIGGER_EMERGENCY_SCREEN` to URGENT and the marketplace one sensibly; add them to the exact-match vocabulary if missing. Test it.
- [ ] `/npp` must render the **sealed, scoped** NPP read from the ledger via `activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')` — the same source `/privacy-notice` uses. Keep the route, the footer link and the `LegalPage` chrome. Degrade honestly if nothing is seeded.
- [ ] Test that the prompt keeps both restored rules and names no copyrighted translation.

### Task 4: A church dashboard that tells the truth (finding F)

**Files:** `src/app/church/dashboard/page.tsx`, a new `src/lib/church/analytics.ts`, a rollup writer for `ChurchDashboardMetric`, tests.

- [ ] Replace every invented number with a real aggregate computed from data, scoped to the church's members by `subjectId`, passed through `suppression.ts`. A suppressed value is shown as suppressed, never as zero.
- [ ] Restore the page's promise that it never shows what an individual member does. Remove any metric that could single out a person below the suppression floor.
- [ ] Billing: read the church's real `subscriptionTier` and `maxMemberLicenses`. If no billing record or payment method exists in the system, say "Billing is not connected yet" — never a hardcoded price, date or card. Remove `4242`. "Manage Billing" must go somewhere real or not be rendered.
- [ ] Populate `ChurchDashboardMetric` from real data with an idempotent daily rollup (upsert on church + date), callable from a cron route guarded by `CRON_SECRET` like `src/app/api/cron/release-escrow/route.ts`.
- [ ] Test that no rendered value is invented and that small cohorts are suppressed.

### Task 5: An honest pastor-availability view (finding G)

**Files:** `src/app/admin/on-demand-pastors/page.tsx`, `src/app/admin/layout.tsx`, tests.

- [ ] There is no presence signal, so the page may not claim anyone is "online", "live", or "currently available". Describe what is actually known: approved, active caseload, capacity.
- [ ] Replace the assumed capacity of 5 with a named, documented constant.
- [ ] Reconcile the role list with the `/admin` middleware floor.
- [ ] Add it to the admin navigation. Test the page's claims.

### Task 6: Escrow conformance and schedulers (findings I, J)

**Files:** `src/lib/escrow/marketplace-distribution.ts`, `__tests__/marketplace-distribution.test.ts`, `scripts/stripe_marketplace_escrow.py`, new `deploy/systemd/*`, `docs/PRE-LAUNCH-CHECKLIST.md`.

- [ ] `calculateMarketplaceFeeBreakdown` must produce the split counselors accepted: 17%, merchant fees included, via `money.ts` `splitFee` with integer basis points. No float money. Default the rate from `DEFAULT_PLATFORM_FEE_BPS`.
- [ ] Release must not recompute the fee from constants; it takes the split recorded at booking.
- [ ] State at the top of the module that the escrow ledger (`src/lib/escrow/ledger.ts`) is the production path and this module is not wired; point callers there.
- [ ] MCC must depend on provider type (pastoral coaching is not health services). Currency is a parameter.
- [ ] Bring the Python script's fee math to the same 17%-inclusive rule, with its own unit tests passing.
- [ ] Ship `deploy/systemd/` service + timer units for BOTH `/api/cron/release-escrow` and `/api/cron/sermon-jobs`, reading `CRON_SECRET` from an environment file. Add sermon-jobs to the checklist.

### Task 7: Make the Python guardrail correct and contained (finding H)

**Files:** `rag_backend/**`.

- [ ] Fix the backwards containment check. A quote must be a faithful excerpt of the verse; appended fabrication fails; a faithful partial passes; a deleted negation fails.
- [ ] Input filter: no substring blocking of ordinary words; no "prompt injection detected" message to a distressed user.
- [ ] Remove the DeepSeek default. The provider must be explicitly configured or the service refuses to start.
- [ ] Remove `create_all` at import. The service must never touch the app's Postgres; require its own database URL.
- [ ] Seed WEB text only. Require an API key header; bind to localhost by default. Pin requirements. Replace the placeholder tone check with a real one or state the limitation honestly.
- [ ] pytest suite covering each fix. A `rag_backend/README.md` stating the TypeScript guardrail in `src/lib/scripture/` is authoritative and this service is not wired into the product.

### Task 8: Sermon text through the scripture gate (original Section F)

- [ ] A church's uploaded sermon can currently put a verse in front of a member without the check the AI's own answers get. Route sermon grounding text that reaches a member through the scripture verifier, fail closed, and test with a misquoted verse in a sermon.

### Task 9: Durable claim events, then cancel and release in the UI

- [ ] Add an append-only `ReviewClaimEvent` written in the same transaction as claim, release and cancel, following `CaseAccessEvent`. Release is the only action that erases the row's own evidence, so this lands first.
- [ ] Then add staff cancel and supervisor release controls to the queue, each collecting a reason before sending.

### Task 10: A church landing page that makes only true claims (finding L)

**Files:** `src/app/(main)/church/page.tsx` (written by the paused agent at 19:07 UTC on 2026-09-16, after the other findings were recorded), tests.

This is public marketing copy, so a false claim here is a deceptive-practice exposure, not a UI nit. Keep the page, its structure and its sections. Correct every claim to one the platform can stand behind.

- [ ] **"HIPAA-compliant"** (twice). The platform is not HIPAA-compliant as a whole; by the user's decision only the clinical lane is in HIPAA scope. Saying the AI triage assistant is HIPAA-compliant is false and pulls ChatRestore into HIPAA scrutiny. Describe the actual scoping.
- [ ] **"Delaware Public Benefit Corporation (PBC) Mission-Lock governance"** and "legally mandated Delaware Public Benefit Corporation". Nothing in the repository establishes that MyVow is a PBC. Remove the corporate-status claim unless it can be sourced; do not invent a substitute.
- [ ] **Pricing contradicts `src/lib/pricing.ts`.** The page sells Community $199 / Impact $399 / Enterprise $799+ flat monthly; the published `ENTERPRISE_TIERS` are Team $25/seat, Ministry $40/seat, Enterprise Custom. Render the tiers from `ENTERPRISE_TIERS` so there is one price list.
- [ ] **"row-level AES-256"** is the exact phrase this team documented as a category error (`infra/keyvault/README.md:23`, the envelope-encryption spec). Describe envelope encryption accurately.
- [ ] **Absolute safety claims**: "Any indicator of domestic hostility or self-harm immediately freezes the chat". No classifier meets "any"; the mission-critical metrics exist precisely to track false negatives. Say what the system does without promising perfection.
- [ ] **Unsourced statistic**: "Pastors spend an average of 15-20% of their work week..." Remove or source it.
- [ ] **Superlatives with nothing behind them**: "the country's premiere networks", "completely anonymized", "real-time". The dashboard applies small-cell suppression; say that.
- [ ] **Every button is dead and the form submits nowhere.** A pastor who fills in name, email and attendance and presses submit loses the data and nobody is contacted. Wire the form to a real, validated, rate-limited route that stores the lead (or reuses an existing contact/lead mechanism if one exists — look first), with a privacy notice at the point of collection. Point every CTA somewhere real, or remove it.
- [ ] Add a `metadata` export. Plain ASCII (the file has em dashes and a curly apostrophe). Test the claims that must never return.

### Task 11: Enforce the safety lock on the server (finding M)

Found during Task 3. When a conversation is locked for safety, `src/app/api/chatrestore/chat/route.ts` still answers the next message on it: its conversation lookup ignores the thread's status, so the freeze is enforced only by the client's crisis screen. A client that fails, a stale tab, or anyone calling the API directly keeps getting AI answers on a thread the system decided to stop.

- [ ] The route must refuse to generate on a thread whose status is locked for safety or suspended by the member, and return a response the client already handles (the crisis/lock path), not a generic error.
- [ ] The refusal must not leak the thread's contents or the reason for the lock beyond what the member's own client already shows.
- [ ] Record the refused attempt the same way other safety refusals are recorded.
- [ ] Test: a locked thread gets no generation (the model is never called), a suspended thread likewise, an active thread is unaffected. Mutation-test the guard.

### Task 12: Close the read path and the unauthenticated plan route (finding N)

Found during Task 11. Safety-critical: the panic exit exists so that whoever takes the member's phone cannot see her counseling history.

- [ ] **Closed threads are still readable without a passkey.** `GET /api/chatrestore/conversations/[id]` returns the full history of a suspended or safety-locked thread; the chat page does not gate safety-locked threads; and conversation resume ignores status, so a locked thread's history loads on the page. Refuse to return messages, title or metadata of a closed thread until the member has re-authenticated through the existing passkey path. Check the conversation LIST endpoint too: titles of closed threads are themselves disclosure. Do not reveal whether a thread is closed to anyone who does not own it.
- [ ] **`/api/chatrestore/plan` works without a session**, falling back to the literal user id `'user123'` — an unauthenticated way to generate and read restoration plans. Require a session, derive the user from it, never from the body or a literal. Search the repo for every other `'user123'` literal and fix each one the same way.
- [ ] **The crisis screen says "A member of our team has been notified."** True for a safety lock, false for a member's own panic suspension, which now leads to the same screen. Make the wording true for each case without revealing to the phone-holder which case it is -- if the two must look identical, the shared wording must be true of both.
- [ ] Tests for each, including that a closed thread's content never appears in any response body, and mutation tests for the read guard and the plan route's auth.

### Task 13: Straight apostrophes defeat the negation check (finding O)

Found during Task 7 by running the TypeScript guardrail against the Python port. `src/lib/scripture/quotes.ts` removes only CURLY apostrophes, so a straight apostrophe splits "don't" into "don" + "t" and neither token is recognised as a negator. Verified under node:
- Colossians 3:13 with "don't" inserted -- reversing its meaning -- is ACCEPTED (overlap 26/28, above the 0.9 threshold).
- A faithful quote of 1 Corinthians 13:5 typed with straight apostrophes is REJECTED.

A member types on a phone keyboard, and the model emits either form, so this is live in the production guardrail.

- [ ] Normalise both straight and curly apostrophes (and any other apostrophe-like codepoint the tokenizer meets) the same way, so contractions stay whole and negated contractions are recognised. Build the curly characters with `String.fromCharCode` -- backslash-u escapes are transliterated in this repo.
- [ ] Check every other place the scripture code handles apostrophes or quote marks (`citations.ts`, `verify.ts`, `quotes.ts` extraction) for the same asymmetry.
- [ ] Add a conformance test for both reported cases, in both apostrophe forms, and mutation-test it.
- [ ] Run the whole scripture suite; the Slice 1 adversarial cases must all still hold.

---

## Revision 2026-09-16 (evening): user decisions

The user decided:
1. **Marketplace fee = 17% platform take PLUS the payment processor's transaction fee, both deducted from the counselor's payout.** Not "17% inclusive" (Task 6 implemented that) and not the paused agent's 20% + fee. $100 on Stripe: platform $17.00, processor fee $3.20, counselor $79.80.
2. **Storage is moving to Azure Blob. Keep the other writer's switch; verify and strengthen it.**
3. **Task 10: report every false claim to the user, and strengthen the page in place. Do not delete it.**
4. **rag_backend: bring its quote checker in line with the TypeScript guardrail, and strengthen the paused agent's guardrails. Delete none of them.**

### Task 6b: Apply "17% + transaction fee" everywhere, without rewriting accepted terms

- [ ] Today the production ledger (`src/lib/escrow/ledger.ts`) splits 17/83 and records NO processor fee; the platform silently absorbs it. Change the payout to: counselor = net - platform take (17%) - processor fee.
- [ ] The processor fee is not known exactly at booking (it varies by card type, country and gateway -- Stripe, Flutterwave and Paystack all differ). Record the ACTUAL fee from the gateway once the charge settles (Stripe: the charge's balance transaction), store it on the escrow in integer minor units, and compute the payout at release from the recorded take and the recorded fee. Never estimate silently; if the actual fee is not yet known, release must wait or fail closed, not guess. Money stays integer minor units and integer basis points.
- [ ] Update `TAKE_RATE_TERMS`, `MARKETPLACE_BENEFITS` and every other place that says "merchant fees included" to state the new formula plainly, with a worked example.
- [ ] **Do not silently rewrite what existing counselors agreed to.** `acceptedTakeRate` stores only the integer 17, not the basis. Add a terms version (or basis) to the acceptance record. Counselors who accepted the fee-inclusive terms stay on them until they re-accept the new terms; new applicants accept the new ones. The ledger must pick the formula from the counselor's accepted terms. Surface a re-acceptance prompt to existing counselors.
- [ ] Update `src/lib/escrow/marketplace-distribution.ts` and `scripts/stripe_marketplace_escrow.py` to the new formula (they currently implement "17% inclusive" from Task 6). Keep them unwired.
- [ ] Tests: $100 -> 17.00 / 3.20 / 79.80; odd amounts sum exactly; an inclusive-terms counselor still gets 83.00; release with an unknown fee does not pay; a refund returns the processor fee handling correctly (decide and state who bears a refunded charge's fee).

### Task 14: Verify and strengthen the move to Azure Blob storage

- [ ] The other writer rewrote `src/lib/storage/blob.ts` (Contabo S3 -> Azure Blob), added `@azure/storage-blob` to `package.json`, and added `azure_functions/` and `src/app/api/webhooks/azure-functions/`. Keep all of it. Read it in full and verify it.
- [ ] Fix the 5 suite failures it causes (4 in `storage-blob.test.ts`, 1 in `sermon-pipeline.integration.test.ts`) by bringing the tests and callers in line with Azure, not by reverting. The sermon storage key moved from `sermons/...` to `churches/.../sermons/...`; check every reader and writer of stored keys, and existing stored keys.
- [ ] Verify: credentials never logged or sent to the client; SAS/URLs short-lived and scoped; containers private; uploads size- and type-limited; tenant (church) isolation in key paths holds; no public read of member or sermon content.
- [ ] The Azure Functions sermon pipeline marks sermons READY WITHOUT the ingestion scripture scan added in Task 8, and writes chunks directly. Route it through the same scan, or have the webhook refuse to mark READY until the scan has run.
- [ ] The webhook must authenticate its caller (shared secret or signature, constant-time) and be idempotent.
- [ ] Update env examples, `docs/PRE-LAUNCH-CHECKLIST.md`, and anything still describing Contabo S3 as the store.

### Task 15: rag_backend conformance, keeping every guardrail

- [ ] Task 13 hardened the TypeScript guardrail; `rag_backend/services/quotes.py` has fallen behind (both negation-position holes, fewer apostrophe forms, cannot extract 'Love doesn't envy', stale description of the TS code). Bring it to the same verdicts.
- [ ] Keep and strengthen every guardrail the paused agent built (input screening, retrieval, deterministic scripture validation, retry loop, tone/safety check, and the rest). Delete none.
- [ ] Add a conformance test that runs the same case table through both implementations (TS via node, Python via pytest) so they cannot drift again.

---

## Revision 2026-09-19: the user's corrections to Task 10 and the other public pages

The user reviewed the claims table and decided:
- **PBC is true.** MyVow is owned by **MyVow Global Tech Corporation, a Delaware Public Benefit Corporation, mission-locked**, registered at **8 The Green, STE A, Dover, DE 19901**. Phone **+1 530 447 1922**. Enquiries **support@myvow.online**. Restore the PBC statement on `/church`, attributed to that entity.
- **Two price lists, both real.** Church plans (a church giving its congregation access to the ChatRestore model): **Community $199/mo, Impact $399/mo, Enterprise $799+/mo**. Entrepreneur/practitioner plans: `ENTERPRISE_TIERS` ($25/seat, $40/seat, Custom). Restore the church tiers on `/church`; keep `ENTERPRISE_TIERS` for practitioners. **Keep the "Most Popular" badge.**
- **Keep** "Pastors spend 15-20% of their week..." and "A Scripture-Grounded AI Companion".
- **MVP launches in September 2026.** Launch wording may say so.
- **Keep** the working lead form and `/admin/church-briefings`.
- **Safety:** state that no automated filter catches every case, AND that the platform measures and tracks the cases it misses (the mission-critical safety-filter precision metrics).
- **HIPAA:** every public page must state the scope accurately -- only licensed-therapist sessions fall under HIPAA; the AI companion and pastoral coaching do not.
- **"Fix all these"** also covers: `/ai/pricing` enterprise features that do not exist, the dead `/contact` form with its fake 555 number and "123 Ministry Lane", and "we verify before we publish".

### Task 16: Apply the user's corrections across the public pages

- [ ] `/church`: restore the PBC statement naming MyVow Global Tech Corporation; restore the three church tiers with their prices and the "Most Popular" badge, sourced from ONE new constant (e.g. `CHURCH_TIERS` in `src/lib/pricing.ts`) rather than literals in the page; keep each tier feature that exists and mark any that does not as coming, never as present; restore the 15-20% statistic; say the MVP launches in September 2026; add the measured-misses sentence to the safety copy. Update the Task 10 tests that forbid these, so they instead pin the new truth.
- [ ] Reconcile `Church.subscriptionTier` (default `'Standard'`) with the church tier ids, and the church dashboard's plan display, so a church's plan name matches the price list.
- [ ] `/ai/pricing` (`ENTERPRISE_TIERS` feature lists): SSO via SAML/OIDC, SCIM, 99.9% uptime SLA, private VPC/on-prem deployment, fine-tuning, seat-management console, data residency choice, "HIPAA-aligned handling", "Your own Scripture Vault corpus". For each, check the code: if it exists, keep it; if not, keep it visibly marked as on the roadmap or coming soon, never as included. "Scripture Vault" must not contradict the WEB-only corpus. "HIPAA-aligned handling" must state the clinical-only scope.
- [ ] `/contact`: replace the fake 555 number and "123 Ministry Lane" with the real company name, address, phone and support@myvow.online; wire the dead form to a real, validated, rate-limited, stored route (reuse the briefing-request pattern or an existing contact route), with a privacy notice at collection.
- [ ] `coach-marketplace.ts` "we verify before we publish": describe what the admin review actually checks.
- [ ] Put the company name, address and contact in ONE constant module and use it everywhere the site states them (footer, legal pages, contact, church page). Search for every other hardcoded company name, address, phone or email and route it through that module.
- [ ] Sweep every public page for "HIPAA" and make each statement match the clinical-only scope.
- [ ] **Privacy address (user, 2026-09-19): use privacy@myvow.online.** The sealed NPP (`src/lib/npp-text.ts`) and BAA (`src/lib/baa-text.ts`) name privacy@myvow.app as the complaint and breach-reporting channel, 13 times in total, and `info@myvow.app` appears twice elsewhere. Zero acknowledgements and zero signatures exist, so edit the sealed bodies in place, re-pin their hashes, and re-seed. Verify both counts are still zero first. Route every other `@myvow.app` address in `src/` through the company-contact module to the `myvow.online` domain.
- [ ] **Encryption copy (user, 2026-09-19): describe what the code uses**, AES-256-GCM envelope encryption (a data key encrypts records; a separate master key protects it). No crypto code change, and no "row-level AES" wording anywhere.
- [ ] **HIPAA framing (user question, 2026-09-19).** Saying only "HIPAA covers licensed-therapist sessions" reads to a member as "my pastoral and AI conversations are unprotected". Every public statement of the scope must be followed by what DOES protect the other lanes, in plain words: the platform's own confidentiality commitments and privacy policy; encryption of sensitive records; the pseudonymous separation of identity from counseling content; that a church never sees an individual's activity; and that clergy and pastoral coaches are mandated reporters for abuse in many states, so confidentiality has the same limits there. Do NOT claim HIPAA applies to the AI or to pastoral coaching, and do NOT imply the absence of HIPAA means the absence of protection. Apply this on `/church`, `/ai/pricing`, `/privacy`, `/contact` and anywhere else HIPAA is named.
