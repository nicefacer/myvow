# The Triage Shield — design

Status: draft for review
Date: 2026-09-04

Six workstreams that put a legally binding consent gate in front of the AI
companion, harden the crisis path, give a user under surveillance a way out,
and make the division roadmap a typed registry rather than a document.

Divisions 2–12 of the roadmap are explicitly V2.0–V5.0 milestones and are NOT
built here. Building eleven RAG divisions today would be scaffolding with no
caller, and every line of it would be maintenance debt. What is built is a
registry with one live division, so adding division two is data entry.

## Audit: what already exists

The consent subsystem is real and good. It is not rewritten here, it is
extended.

| Capability | Location |
| --- | --- |
| Hash-sealed disclosures, append-only consent ledger | `src/lib/consent.ts`, `DisclosureDocument`, `EngagementConsent` |
| Scroll-to-end blocking gate | `src/components/counseling/DisclosureGate.tsx` |
| Clinical/pastoral separation frozen per session | `providerTypeAtMatch` |
| Consent + session in one transaction | `openSessionWithConsent` |
| Safety-before-firewall ordering | `src/lib/chat-guard.ts` |
| Encrypted safety-event triggers | `src/lib/safety.ts` |
| Passkey/WebAuthn | `src/components/auth/PasskeyGate.tsx` |

What is missing: any disclosure covering the AI itself, any crisis screen the
user cannot dismiss, any panic control, any roadmap page, any division
registry.

## Findings this design fixes

**F1 — crisis matcher matches substrings.** `analyzeSafetyRisk`
(`src/lib/safety.ts:35`) uses `content.includes(kw)` against bare keywords.
Verified false positives:

```
"I want to build my skill in listening"  -> URGENT   (matched "kill")
"She is a skilled counselor"             -> URGENT   (matched "kill")
"He begun to change"                     -> URGENT   (matched "gun")
```

Each hard-blocks the user's message, files an encrypted `SafetyEvent`, and
returns a crisis script. It breaks the product and fills the safety ledger with
noise, which is the one table that must be clean under subpoena.

**F2 — the crisis button is a surveillance hazard.** `CrisisSOSButton`
(`src/components/coach/CrisisSOSButton.tsx:33`) is a fixed, red, `animate-pulse`
button labelled "Crisis SOS". On a monitored device it announces to an abusive
partner exactly what the user is doing.

**F3 — the safety ledger has an un-attributable bucket.**
`src/app/api/chatrestore/chat/route.ts:176` files events under the literal string
`'guest'` when unauthenticated, and `SafetyEvent.userId` carries no foreign key.
Every unauthenticated crisis disclosure from every different person collapses
into one row-set that cannot be attributed to a human.

**F4 — no session expiry.** `src/lib/auth.ts:131` is `session: { strategy:
'jwt' }` with no `maxAge`, so NextAuth defaults to 30 days with no idle timeout,
and no rationale is documented anywhere. HIPAA §164.312(a)(2)(iii) (automatic
logoff) is *addressable*, not required, but addressable means assessed and
either implemented or documented. Neither happened.

**F5 — `SUSPENDED_BY_USER` is dead.** The value exists in
`CounselingSessionStatus` (`prisma/schema.prisma:1691`) and is referenced
nowhere in the codebase.

**F6 — disclosure text is self-declared un-reviewed.**
`src/lib/disclosure-text.ts:5` says so plainly. This design adds new legal
assertions and inherits that blocker; see Non-goals.

## A. AI companion disclosure gate

Part 3's agreement becomes a sealed disclosure in the ledger that already
exists, rather than a parallel mechanism.

- `ProviderType` gains `AI_COMPANION`.
- `EngagementConsent.counselorId` becomes nullable. AI consent has no
  counselor. A check constraint keeps `counselorId` non-null for the two human
  provider types, so the column cannot go null for a real engagement.
- `AI_COMPANION_DISCLOSURE_V1` is added to `disclosure-text.ts`, carrying
  section 1 (scope of automated triage), section 2 (marketplace provider
  separation and privacy limits) and section 3 (emergency protocols).
- `activeDisclosureFor('AI_COMPANION')` and a new
  `recordPlatformConsent(subjectId)` reuse the existing hash verification
  verbatim. A body edited in the database still throws rather than binding
  someone to unreconstructable text.
- One active AI consent per subject per disclosure version, enforced by a
  partial unique index. Re-acknowledgement is required when a v2 is seeded.

`DisclosureGate` gains an explicit checkbox, because Part 3's text is written to
be accepted by checking a box. The existing scroll-to-end gate stays; the
checkbox is enabled only once the document has been read to the end. Both
conditions, not either.

`/api/chatrestore/chat` refuses a subject with no active AI consent, returning a
machine-readable code the client turns into the gate. The refusal lives beside
the auth check, ahead of `guardChatRequest`, so an un-consented request never
reaches the model or the safety pipeline.

### Chat moves fully behind auth

Decided: the AI companion is authenticated-only. This closes F3 by
construction, since every message then carries a real `subjectId`.

Flow: landing page chat box → send → email login → passkey → AI disclosure
gate (first time only) → chat dashboard.

**Open conflict, flagged for decision.** The requested behaviour is that the
guest's typed text survives the trip through login and is shown back to them.
`PendingMessageContext.tsx:8-19` deliberately refuses to do this for signed-out
users, and its stated reason is sound: registration with email verification
takes minutes, and holding "he hit me last night" in the browser for that whole
window to save one retype is a bad trade.

Recommendation: preserve in memory only. React context already survives
client-side navigation, so text survives the fast same-tab **login** path and is
shown back on the chat screen. It does not survive **registration**, where the
email round trip may lose the tab entirely; there the user retypes. The
alternative — an encrypted server-side draft — would put crisis text on the
server *before* consent was recorded, which inverts the entire point of the
gate. `sessionStorage` is what this file already migrated away from.

## B. Crisis matcher: word boundaries, then a classifier

`analyzeSafetyRisk` is extracted into a pure, network-free
`src/lib/safety/matcher.ts` that takes a string and returns a tier. No database,
no fetch, so it is exhaustively unit-testable.

Three tiers:

1. **DEFINITE** — anchored phrase regex over unambiguous multi-word triggers
   ("kill myself", "end my life", "he hit me", "hurt myself"). Returns URGENT
   immediately. **No model call**, so the path that must never be slow or
   unavailable stays synchronous and offline.
2. **AMBIGUOUS** — a word-boundary match that needs context to judge. Sent to
   the classifier behind a hard timeout (1500ms).
3. **CLEAR** — no match. LOW.

Word boundaries alone kill the `skill`/`begun` class in F1. A negation and
attribution guard handles "I don't want to hurt myself" and quoted speech; note
that reported speech is not uniformly safe — "he said he would hurt me" is a
genuine risk disclosure — so the guard suppresses first-person negation only and
leaves third-party attribution escalated.

**Fail-safe on classifier timeout or error: never silently drop.** The turn
returns the normal response *plus* pinned safety resources, and files a
`SafetyEvent` at MODERATE with `status: PENDING` for human review. Failing open
would miss a crisis; failing closed would hard-block a paying user on an
unrelated outage. Degrading to "answer, but surface help, and tell a human" does
neither.

## C. Safe-room panic and session suspend

A subtle gold cross, `fixed`, low contrast, no text label — replacing the red
pulsing button of F2, which is deleted. Triggered by tap, or by pressing Escape
twice.

Order of operations matters, because the sub-50ms target is only real if nothing
waits on the network:

1. Swap to the decoy view synchronously from React state. First, and blocking
   nothing.
2. Clear in-memory chat state, and the chat keys in `localStorage`,
   `sessionStorage` and IndexedDB.
3. `history.replaceState` so the back button cannot restore the chat view.
4. *Then* fire-and-forget `POST /api/chatrestore/panic`.

The decoy is a real route rendering a plausible "Daily Readings & Community
Calendar", not an overlay — an overlay is inspectable and restorable.

Server side, `AiConversation` gains a `status` enum (`ACTIVE`,
`SUSPENDED_BY_USER`) and a `suspendedAt` timestamp, retiring F5's dead value by
giving it a real caller. The endpoint suspends only conversations owned by the
calling subject.

**Authentication survives**, as decided, and this is lawful: no US statute
requires a panic control to terminate a session, and HIPAA's automatic-logoff
spec is addressable and concerns idle timeout, not user-initiated panic.

**Re-entry**: reopening counseling content or chat history requires one passkey
tap, via the existing `@simplewebauthn` integration. Navigation, calendar and
the rest of the app stay open. This closes the device-seizure gap — the decoy
defends against someone reading over a shoulder, not against someone taking the
unlocked phone — without the logout the user explicitly did not want. Resume
lands the user back in the suspended conversation exactly where they stopped.

## D. Division registry

`src/lib/divisions/registry.ts` holds a typed record per division: id, version,
compliance regime, safety priority, and `status: 'LIVE' | 'PLANNED'`.
`marriage_family` is LIVE. Every other division is PLANNED, and routing to one
throws, mirroring the `ValueError` in the reference script.

The router wraps `guardChatRequest`; it does not replace it. Safety ordering,
rate limiting and the firewall are already correct and stay where they are. The
registry chooses *which* safety priority and compliance regime apply, and the
existing guard enforces them.

No RAG code, no vector databases, no per-division prompts are written here.

## E. Roadmap page and per-viewer grants

`RoadmapAccessGrant`: label, hashed secret (argon2id, never plaintext), issuing
admin, `expiresAt`, `revokedAt`, `lastViewedAt`, `viewCount`.

An admin mints a named grant per viewer and can revoke one without disturbing
the others. `/roadmap` takes a password, verifies against unrevoked unexpired
grants, and sets a signed httpOnly cookie scoped to that path. Attempts are rate
limited through the existing `rateLimit` helper, and both successes and failures
are audited.

The page renders the version milestones and the twelve division architectures.

## F. Session expiry

Set an explicit `maxAge` and `updateAge` on the NextAuth session, and document
the assessment in `docs/PRE-LAUNCH-CHECKLIST.md` so the addressable
specification in F4 is answered rather than ignored.

## Non-goals

- Divisions 2–12: no data ingestion, no vector stores, no division prompts.
- Legal review of the disclosure text. F6 stands. This design produces text of
  the right shape in the right mechanism; counsel sign-off remains a launch
  blocker tracked outside the code.
- Azure Key Vault cutover, which is already designed and unwired elsewhere.
- Mandated-reporter and COPPA workflows, which belong to V2.0 divisions.

## Testing

Every workstream ships with unit tests, run serially per the existing jest
config. The matcher is pure and gets adversarial coverage: each F1 false
positive becomes a regression test, alongside negation, attribution, and
classifier-timeout fallback. Consent tests cover the null-counselor path, the
provider-type mismatch guard, and hash-tamper rejection. Panic tests cover
ownership enforcement on suspend. Grant tests cover expiry, revocation and rate
limiting.

Definition of done: the full suite passes, not just the new files.
