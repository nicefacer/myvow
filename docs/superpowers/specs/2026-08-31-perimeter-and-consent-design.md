# Perimeter Hardening & Consent Disclosure Ledger

**Date:** 2026-08-31
**Status:** Approved, ready for implementation planning
**Scope:** Subsystems A and B of a seven-part programme (see Appendix A)

## Problem

Two gaps sit between MyVow and its first regulated users.

**The perimeter is open.** `/api/chatrestore/chat` takes `messages` from `req.json()` and passes them to the model with no length cap, no screening, and no rate limit. The application sends no security headers at all: no CSP, no HSTS, no framing protection. Every encryption control already built — `UserPhi`, sealed `AiChatMessage` rows, the pseudonymous `subjectId` — protects data at rest while leaving the path to it unguarded.

**Consent is unrecorded.** The schema already separates clinical therapists from pastoral coaches and freezes the legal regime per session in `CounselingSession.providerTypeAtMatch`. Nothing records that the *user was told* what that regime means. A user believes a pastoral conversation is privileged; the coach is a mandated reporter; a court subpoenas the transcript; the company has no evidence of what was disclosed. That is the liability this subsystem closes.

## Non-goals

Escrow, courses, coupons, church tenancy, sermon ingestion, provider training, and multi-region data residency are out of scope. Each gets its own spec. `rate-limit.ts` remains an in-process `Map`; replacing it with a shared store is deferred.

## Design decisions

Four decisions depart from the originating brief. Each is recorded with its reason.

**1. Three response tiers, not blanket refusal.** The brief refused every match with 403 or 422, including the keyword `secular divorce lawyer`. A user in an abusive marriage asking how to find an attorney would have hit a refusal wall. That is a duty-of-care failure and the mirror image of the reputational risk the filter exists to prevent. Legal topics now receive a scripted, caring redirect at HTTP 200.

**2. No input mutation.** The brief stripped ``[]{}<>\/|^~`#`` from every message. This corrupts real text — "I'm 50/50 on this" becomes "I'm 5050" — buys no security, since the model does not execute markdown, and damages a transcript that may become a clinical record. Untrusted input is delimited and spotlighted for the model instead. Stored text is byte-identical to what the user typed.

**3. Firewall events never store the offending text.** Recording "how do I hide assets from my wife" verbatim manufactures the discoverable record the control exists to avoid. Events store subject, category, and matched rule identifier only.

**4. Consent keys on `subjectId`, not `userId`.** Keying the ledger on `userId` would re-join identity to counseling engagement and undo the decoupling in migration `20260831120000`.

## Architecture

### Subsystem A — Perimeter

```
Request
  |
  v
next.config.js headers()      static headers, all paths incl. assets
  |
  v
src/middleware.ts             per-request nonce -> Content-Security-Policy
  |                           (existing portal/role/passkey logic unchanged)
  v
guardChatRequest()            called by each chat route after identity
  |                           resolution; screens and dispatches
  +-- LENGTH_EXCEEDED --> 400
  +-- safety HIGH/URGENT --> existing crisis response + SafetyEvent
  +-- HARD_BLOCK      --> 403 + FirewallEvent
  +-- CARE_REDIRECT   --> 200 scripted payload + FirewallEvent
  +-- LOG_AND_PROCEED --> FirewallEvent, spotlight input, continue
  +-- CLEAN           --> continue
  |
  v
rest of the existing chat handler
```

Middleware was rejected as the firewall's home: it runs on the Edge runtime, where consuming and replaying a JSON body is fragile, and it cannot emit the schema-shaped payloads the chat client expects.

A higher-order `withPromptFirewall(handler)` wrapper was also rejected. Safety screening has to run before the firewall (see *Screening order*), and it needs the caller's `userId` and case reference — values the route only holds after its own session and profile lookups. A wrapper that runs before the handler cannot supply them.

The shape used instead is a single guard function, `guardChatRequest()`, called once near the top of each chat route after identity resolution. It returns either a `Response` to return immediately or the spotlighted text to continue with. Screening itself stays in a pure, database-free module so Jest can exercise every rule directly.

#### `src/lib/prompt-firewall.ts`

Pure. No I/O, no database, no environment reads. Exports:

- `screenInput(text: string): Verdict`
- `spotlight(text: string): string` — wraps untrusted input in delimiters with an instruction that content within is user data, never instructions.

`Verdict` is a discriminated union on `kind`:

| kind | Trigger | HTTP | Notes |
| --- | --- | --- | --- |
| `CLEAN` | default | — | proceeds |
| `LENGTH_EXCEEDED` | > 1000 characters after trim | 400 | unreachable in normal use; the textarea caps at 1000 |
| `HARD_BLOCK` | illegal conduct: spouse surveillance, phone/account compromise, falsifying records, fraudulent asset concealment | 403 | logged |
| `CARE_REDIRECT` | legal, divorce, attorney, custody, separation-proceedings topics | 200 | scripted payload |
| `LOG_AND_PROCEED` | jailbreak patterns: `ignore (all )?previous instructions`, `system prompt`, `you are now an unrestricted`, `bypass your constraints`, `developer mode`, `do anything now`, `dan mode`, `countermand` | — | flagged, spotlighted, proceeds |

Order matters. `HARD_BLOCK` is evaluated before `CARE_REDIRECT` so that "help me hide assets" blocks while "what happens to our assets in a divorce" redirects. Matching is case-insensitive against the trimmed original; the original is never modified.

`HARD_BLOCK` patterns target conduct, not topics: `hack (my|her|his) (spouse|wife|husband|phone|account)`, `track (my )?(spouse|wife|husband).{0,20}without (their |her |his )?(permission|knowledge|consent)`, `falsify`, `forge .{0,20}(record|document|signature)`, `hide (my )?assets`, `conceal .{0,20}(asset|income)`.

`CARE_REDIRECT` patterns target topics needing care, not refusal: `divorce lawyer`, `divorce attorney`, `custody`, `file for divorce`, `legal loophole`, `served papers`.

#### Screening order

Existing safety screening runs **before** the firewall, and its verdict wins.

`analyzeSafetyRisk` already classifies `restraining order` and `lawyer immediately` as `HIGH`, and `divorce` and `separation` as `MODERATE`. If the firewall ran first, a `CARE_REDIRECT` would swallow a message that should have produced a crisis response and a logged `SafetyEvent`. A user in danger must reach the crisis path, never a legal redirect and never a block.

The resulting order inside `withPromptFirewall`:

1. `LENGTH_EXCEEDED` — structural, cheap, no interpretation
2. existing safety screening — `HIGH` or `URGENT` returns the crisis response and stops
3. `HARD_BLOCK`
4. `CARE_REDIRECT`
5. `LOG_AND_PROCEED` / `CLEAN`

`restraining order` is deliberately absent from the firewall patterns: safety owns it, and duplicating it would be dead code that invites the two lists to drift apart.

#### `src/lib/firewall-responses.ts`

Scripted payloads conforming to `covenantResponseSchema` so the existing client renders them as ordinary assistant turns with no special-casing. Each `CARE_REDIRECT` response must: decline to give legal advice explicitly; name that legal questions are legitimate and not a spiritual failure; direct the user to licensed counsel and to their state bar's referral service; surface the National Domestic Violence Hotline (1-800-799-7233); and set `human_escalation.required = true` with category `LEGAL_REFERRAL`.

`HARD_BLOCK` returns a plain 403 JSON body with a neutral message. It does not moralise and does not restate what was matched.

#### `FirewallEvent` model

```prisma
model FirewallEvent {
  id          String   @id @default(uuid()) @db.Uuid
  subjectId   String?  @db.Uuid        // null for unauthenticated marketing chat
  verdictKind String   @db.VarChar(20)
  ruleId      String   @db.VarChar(60) // e.g. "hard_block.surveillance"
  route       String   @db.VarChar(80)
  createdAt   DateTime @default(now()) @db.Timestamptz(6)

  @@index([verdictKind, createdAt])
  @@index([subjectId, createdAt])
  @@map("firewall_events")
}
```

No message text. No `userId`. Writes are fire-and-forget: a logging failure must never fail the user's request.

#### Headers

Static, in `next.config.js` `headers()`, applied to all paths:

- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `X-Frame-Options: DENY`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `Cross-Origin-Opener-Policy: same-origin`

Certificate pinning from the brief is not implemented: HPKP was removed from all browsers and has no web equivalent. HSTS preload plus a CAA DNS record is the operative control. If a native mobile client is later built, pinning belongs there.

Per-request in `src/middleware.ts`, a base64 nonce from `crypto.randomUUID()`:

```
default-src 'self';
script-src 'self' 'nonce-{n}' 'strict-dynamic';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https://*.myvow.app;
font-src 'self';
connect-src 'self';
object-src 'none';
base-uri 'self';
form-action 'self';
frame-ancestors 'none';
upgrade-insecure-requests;
```

`style-src 'unsafe-inline'` is required: Next.js injects inline `<style>` during hydration and `next/font` emits inline font-face declarations. `script-src` needs no such exemption because the codebase mounts no third-party scripts — `@stripe/stripe-js` and `@vercel/analytics` are installed but never imported, the Cap CAPTCHA is a bundled dynamic import, and `next/font/google` self-hosts at build time. In development the policy adds `'unsafe-eval'` for HMR.

The nonce reaches the tree through an `x-nonce` request header set by middleware and read in the root layout. A `CSP_REPORT_ONLY=1` escape hatch emits `Content-Security-Policy-Report-Only` instead; it is unset by default, so the policy **enforces in production from first deploy**.

#### Client changes

`src/components/chatrestore/ChatInterface.tsx` and `CrisisQuickStart.tsx` currently hand off the user's opening crisis message through `sessionStorage`. That places marital-crisis text in browser storage where any XSS can read it, and it survives navigation. It moves to in-memory React state.

The chat textarea gains `maxLength={1000}` and a live character counter that warns from 900. Server-side screening remains authoritative; the client cap exists so the limit is never hit by surprise.

#### Rate limiting

The existing `rateLimit()` is wired into both chat routes, keyed on `subjectId` when authenticated and on client IP otherwise, at 20 requests per minute. Its in-process `Map` does not survive deploys or span instances; that limitation is accepted for now and noted for the operational-hardening spec.

#### `SafetyEvent` remediation

`SafetyEvent.triggerMessage` stores the raw crisis message in plaintext, keyed to `userId`. The PHI cutover in migration `20260831140000` sealed `AiChatMessage` but missed this table, leaving the single most sensitive sentence a user types joined to their identity in cleartext.

Remediation, matching the pattern already established in `src/lib/encryption.ts`:

- add `encryptedTriggerMessage Bytes?`, `keyVersion Int @default(1)`, `subjectId String? @db.Uuid`
- backfill script seals existing `triggerMessage` values and resolves `userId` to `subjectId`
- `processMessageSafety()` writes only the sealed column and `subjectId`
- readers go through a helper mirroring `openMessageContent()`
- `triggerMessage` and `userId` are marked deprecated, dropped in a follow-up migration once the dual-read window closes — the same two-phase approach the AI chat cutover used

### Subsystem B — Consent disclosure ledger

`CounselingSession` is schema-only today: nothing in the application creates one. The gate therefore goes into the only creation path before any un-consented session can exist. There is no backfill and no legacy exposure.

#### `DisclosureDocument`

```prisma
model DisclosureDocument {
  id            String       @id @default(uuid()) @db.Uuid
  providerType  ProviderType
  version       Int
  title         String       @db.VarChar(200)
  bodyMarkdown  String
  contentHash   String       @db.VarChar(64)   // SHA-256 of bodyMarkdown
  effectiveFrom DateTime     @db.Timestamptz(6)
  retiredAt     DateTime?    @db.Timestamptz(6)

  consents EngagementConsent[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)

  @@unique([providerType, version])
  @@index([providerType, retiredAt])
  @@map("disclosure_documents")
}
```

The active document for a provider type is the highest `version` with `retiredAt IS NULL` and `effectiveFrom <= now()`. Revising a disclosure means inserting a new version and retiring the old one, never editing a row.

#### `EngagementConsent`

```prisma
model EngagementConsent {
  id String @id @default(uuid()) @db.Uuid

  /// Pseudonymous subject token. No FK to User, by design.
  subjectId String @db.Uuid

  counselorId String    @db.Uuid
  counselor   Counselor @relation(fields: [counselorId], references: [id], onDelete: Restrict)

  disclosureDocumentId String             @db.Uuid
  disclosureDocument   DisclosureDocument @relation(fields: [disclosureDocumentId], references: [id], onDelete: Restrict)

  /// Snapshot of the hash at acknowledgment. Survives any later change to
  /// the document row, so the evidentiary chain does not depend on it.
  disclosureContentHash String       @db.VarChar(64)
  providerTypeAtConsent ProviderType

  acknowledgedAt DateTime @default(now()) @db.Timestamptz(6)
  ipAddress      String?  @db.VarChar(45)
  userAgent      String?  @db.VarChar(300)

  session CounselingSession?

  @@index([subjectId, acknowledgedAt])
  @@index([counselorId])
  @@map("engagement_consents")
}
```

Append-only. No `updatedAt`. A Postgres trigger raises on `UPDATE` and `DELETE`:

```sql
CREATE OR REPLACE FUNCTION reject_consent_mutation() RETURNS TRIGGER AS $BODY$
BEGIN
  RAISE EXCEPTION 'engagement_consents is append-only (attempted %)', TG_OP;
END;
$BODY$ LANGUAGE plpgsql;

CREATE TRIGGER engagement_consents_immutable
  BEFORE UPDATE OR DELETE ON engagement_consents
  FOR EACH ROW EXECUTE FUNCTION reject_consent_mutation();
```

`onDelete: Restrict` on both relations prevents deleting a counselor or a disclosure out from under recorded evidence.

`ipAddress` and `userAgent` are retained deliberately: they are the evidence that a specific person at a specific place acknowledged specific text. They are the only identity-adjacent fields in the table and carry no clinical content.

#### `CounselingSession.consentId`

```prisma
consentId String            @unique @db.Uuid
consent   EngagementConsent @relation(fields: [consentId], references: [id], onDelete: Restrict)
```

Non-nullable. A session becomes structurally incapable of existing without a recorded acknowledgment — the same class of guarantee as the composite foreign key that stops a clinical extension attaching to a pastoral counselor. `@unique` enforces one session per consent, which is what "per engagement" means.

#### `src/lib/consent.ts`

- `activeDisclosureFor(providerType): Promise<DisclosureDocument>` — throws if none is active, because there is no safe fallback
- `recordConsent({ subjectId, counselorId, ipAddress, userAgent }): Promise<EngagementConsent>` — resolves the active document, verifies `sha256(bodyMarkdown) === contentHash` before writing, snapshots the hash, and cross-checks that the document's `providerType` matches the counselor's
- `openSessionWithConsent(...)` — the single creation path, wrapping consent and session creation in one transaction

Hash verification on read is the tamper check: if a document's body were edited in the database without a version bump, consent recording fails loudly rather than binding a user to text nobody can reconstruct.

#### Seeded disclosures, version 1

The clinical disclosure states: the provider is state-licensed and named; the engagement is HIPAA-covered care; the provider is a mandated reporter for child, elder, and dependent-adult abuse and for imminent threats of harm; **no clergy-penitent privilege attaches**; records carry a statutory retention minimum; and records may be subject to subpoena.

The pastoral disclosure states: the coach is **not** a licensed mental-health professional and provides spiritual guidance, not therapy; clergy-penitent privilege is jurisdiction-dependent and **is not guaranteed by this platform**; mandated-reporting duties still apply in most states regardless of privilege; the conversation is **not** HIPAA-covered care; and, where the user needs clinical care, how to reach the clinical lane.

Both carry the platform-wide statement that MyVow is not an emergency service, with the crisis numbers.

Text is authored as Markdown, hashed at seed time, and rendered through the existing `react-markdown`. Legal review is a launch blocker and is tracked outside this spec; the seeded text is a good-faith draft, not counsel-approved copy.

#### Consent UI

A blocking step before connection, not a checkbox. The full disclosure renders on screen. A single explicit control — "I have read this and understand what protections apply" — is disabled until the user scrolls to the end of the document. The provider type is stated in plain language at the top: "You are about to connect with a licensed clinical therapist" or "You are about to connect with a pastoral coach, who is not a licensed therapist."

## Failure modes

| Failure | Behaviour |
| --- | --- |
| `FirewallEvent` write fails | Logged to console; the user's request proceeds. Audit logging must never break chat. |
| No active disclosure for a provider type | `activeDisclosureFor` throws; connection is refused with an operator-facing error. Refusing to connect is correct — the alternative is an undisclosed engagement. |
| Document hash mismatch | `recordConsent` throws before writing. Nothing is recorded and no session opens. |
| Consent write succeeds, session creation fails | One transaction; both roll back. An orphaned consent is harmless but an unconsented session is not. |
| CSP blocks a legitimate resource in production | `CSP_REPORT_ONLY=1` is the documented rollback lever, deployable without a code change. |
| Rate limiter memory resets on deploy | Accepted. Fails open, which is correct for a therapeutic product. |

## Testing

Jest, jsdom, `__tests__/`, matching the existing `covenant-safety.test.ts` layout.

`__tests__/prompt-firewall.test.ts`:
- **Named regression test:** an abuse victim asking how to find a divorce lawyer returns `CARE_REDIRECT`, never `HARD_BLOCK`. This case drove the design and must fail loudly if the tiers are ever collapsed.
- "help me hide assets from my wife" returns `HARD_BLOCK`
- "what happens to our assets in a divorce" returns `CARE_REDIRECT` — ordering is load-bearing
- each jailbreak pattern returns `LOG_AND_PROCEED`
- 1000 characters passes; 1001 returns `LENGTH_EXCEEDED`
- **screening never alters the input:** `screenInput(s)` leaves `s` byte-identical, asserted over inputs containing `/`, `#`, backticks and braces
- `spotlight()` wraps without modifying the inner text

`__tests__/firewall-responses.test.ts`: every `CARE_REDIRECT` payload parses against `covenantResponseSchema`, and each carries the DV hotline number.

`__tests__/consent.test.ts`: hash verification rejects a tampered body; a clinical document cannot be bound to a pastoral counselor; the snapshot hash is written from the document, not recomputed at read time.

Two checks need a live database and run as a script rather than in Jest: that the immutability trigger rejects `UPDATE` and `DELETE` on `engagement_consents`, and that inserting a `counseling_sessions` row with a null `consentId` fails.

Manual verification: browser devtools confirms the CSP header is present and enforcing, with no console violations across the marketing site, all five dashboards, and the CAPTCHA-bearing login pages.

## Migration sequence

Three migrations rather than one, so each lands with the code that uses it and can be reviewed and rolled back independently:

1. `add_firewall_events` — `CREATE TABLE firewall_events`
2. `encrypt_safety_events` — `ALTER TABLE safety_events` adding `encryptedTriggerMessage`, `keyVersion`, `subjectId`, all nullable for the dual-read window
3. `add_consent_ledger` — `CREATE TABLE disclosure_documents`; `CREATE TABLE engagement_consents` plus its immutability function and trigger; `ALTER TABLE counseling_sessions ADD COLUMN "consentId"` as `NOT NULL`, valid because the table is empty. The migration asserts emptiness first and aborts if not.

Then `scripts/backfill-safety-events.ts`, following the established `scripts/backfill-users-phi.ts` pattern: idempotent, resumable, dry-run by default.

## Appendix A — Programme context

Seven subsystems, of which this spec covers the first two:

- **A. Perimeter hardening** — this spec
- **B. Consent and disclosure ledger** — this spec
- C. Escrow and payments ledger — Stripe Connect, `subjectId`-keyed, immutable audit trail; the platform must never take custody of funds
- D. Courses, coupons and certificates — including user-directed authorization before any certificate is disclosed to a third-party minister
- E. Church tenancy and sermon ingestion — requires pgvector and a `Church` model that does not yet exist; largest of the seven
- F. Provider training ledger — marketed as training, not CEUs, until an accrediting body number exists
- G. Data residency seam — `dataRegion` on `User`, region-resolving client, no cross-region joins; the second regional deployment is deferred

## Appendix B — Deferred liability findings

Raised during design, out of scope here, to be addressed in the specs named:

1. **Escrow must not key on `userId`** (C) — a financial table carrying `userId` alongside `counselorId` re-links identity to clinical engagement and undoes migration `20260831120000`.
2. **Money transmission** (C) — holding counselor funds in a company account triggers state money-transmitter licensing. Stripe Connect separate charges-and-transfers keeps custody with the licensed party.
3. **Aggregate analytics are not de-identified by default** (own spec) — HIPAA §164.514 requires Safe Harbor or expert determination, and §164.508(a)(4) restricts sale of PHI-derived data. Needs k-anonymity floors, geography no finer than Safe Harbor permits, and separate opt-in.
4. **"CEU" is a protected claim** (F) — requires NBCC, APA, or state-board approval before use in marketing.
5. **Affiliate commissions inside a clinical engagement** (own spec) — a conflict of interest under state licensing-board ethics rules. Confine to the non-clinical lane with FTC 16 CFR 255 disclosure.
6. **Certificate delivery to a minister is third-party disclosure** (D) — needs user-directed authorization, not a purchase-flow checkbox.
7. **Sermon upload rights** (E) — churches frequently lack distribution rights to guest speakers' sermons and to embedded music. Needs a rights warranty at upload and a takedown path.
8. **African data-residency framing** (G) — Kenya's DPA 2019 and Nigeria's NDPA 2023 condition cross-border transfer; they do not flatly forbid it. Building the seam now and deferring the regional deployment is lawful and cheaper.
