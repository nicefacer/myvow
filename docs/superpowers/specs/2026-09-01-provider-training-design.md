# Provider Training

**Date:** 2026-09-01
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem F. Depends on D (courses) and C2b (ROSCA), both merged.

## Problem

Counselors must maintain continuing education to keep their state licences current, and the platform already interfaces with the networks that supply them. Monetising the supply side is a named revenue line with nothing built.

The hazard is in the naming. "CEU" is a credentialing claim, not a marketing word.

## Design decisions

**1. Reuse the course machinery rather than duplicating it.**

`Course` gains an `audience` discriminator. Modules, questions, deterministic scoring, the human review gate, certificates and public verification are reused exactly as built for subsystem D. The cost is a nullable couple price on a training course; the alternative was duplicating six models and their tests, and then fixing scoring bugs twice.

**2. The credential label is computed, not written.**

`credentialLabel(course)` returns `CONTINUING_EDUCATION` only when both `accreditingBody` and `accreditationProviderNumber` are set, and `TRAINING` otherwise. Certificate wording, catalogue copy and the counselor's badge all derive from it.

Calling something a CEU without NBCC, APA or state-board approval is a false credentialing claim, and a clinician who relied on it to satisfy a licence requirement would have a real complaint. Making the claim impossible to express is stronger than a copy guideline that a marketing edit can quietly break.

**3. Training records snapshot the accreditation state at completion.**

Body, provider number and contact hours are copied onto the record as they stood that day. Gaining accreditation later does not retroactively accredit past completions, and a record implying otherwise would be a false statement about a named person's credentials.

**4. A lapsed badge does not delist a counselor.**

The badge disappears and they are prompted to renew; their listing and bookability are untouched. Training is a mark of currency, not a licence — MyVow is not their licensing board, and gating someone's income on a credential the platform invented invites a fairness argument worth avoiding.

**5. `contactHours` is `Decimal(4,2)`.**

Accrediting bodies work in halves and quarters of an hour. The integer-minor-units convention is a *money* rule; forcing hours into tenths would be obscure for no benefit.

**6. One rename in merged code.**

`validateRetainerConsent` becomes `validateAutoRenewalConsent`. `rosca.ts` now serves two subscription types and the retainer-specific name would actively mislead. Behaviour is identical.

## Non-goals

Seeking accreditation itself — that is a business process, not code. The schema holds the fields so that the day a provider number exists, one row update changes what every certificate says. Course authoring remains admin-side seeding, as in D.

## Architecture

```
Course.audience = PROVIDER
   ├─ accreditingBody / accreditationProviderNumber (both nullable)
   │        │
   │        ▼
   │   credentialLabel() ──▶ TRAINING            (either missing)
   │                     ──▶ CONTINUING_EDUCATION (both present)
   │                              │
   ▼                              ▼
access granted by EITHER      certificate wording,
  active subscription           catalogue copy,
  OR paid enrollment            badge label
   │
   ▼
modules, questions, scoring, review gate, certificate   (all reused from D)
   │
   ▼
CounselorTrainingRecord
   ├─ snapshots body / number / contactHours as at completion
   ├─ expiresAt from the course validity period
   └─ badge is current while any record has not expired
```

### Data

**`Course`** gains:
- `audience` (`CLIENT` / `PROVIDER`), default `CLIENT`
- `couplePriceCents` becomes nullable
- `accreditingBody` (nullable), `accreditationProviderNumber` (nullable)
- `contactHours` `Decimal(4,2)` nullable
- `validityMonths` nullable — how long a completion stays current

**`CounselorTrainingRecord`** — `counselorId`, `courseId`, `enrollmentId` (unique), `certificateId?`, `completedAt`, `expiresAt?`, and the snapshots: `contactHoursAtCompletion`, `accreditingBodyAtCompletion`, `accreditationNumberAtCompletion`, `credentialLabelAtCompletion`.

**`TrainingSubscription`** (F2) — `counselorId`, `annualPriceCents`, `currency`, `stripeSubscriptionId` (unique), `status`, period bounds, plus the ROSCA consent evidence in the same shape as `RetainerSubscription`: exact terms text, hash, timestamp, IP, user agent.

### Access

One predicate: a counselor may take a `PROVIDER` course if they hold an active `TrainingSubscription`, **or** an `ACTIVE` `CourseEnrollment` for that specific course. Tested with each, with both, and with neither.

### Enrollment

Provider enrollments use the existing `CourseEnrollment` at `tier: SINGLE`, `seatCount: 1`, partner fields null. A `PROVIDER` course requested on the couple tier is rejected — there is no such thing as a couple taking clinical training.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Course has a body but no provider number | `credentialLabel` returns `TRAINING`. A partial claim is no claim. |
| Accreditation added after completions exist | Past records keep their snapshot and still read `TRAINING`. Only new completions carry the new label. |
| Course has no `validityMonths` | `expiresAt` is null; the record never lapses. Deliberate — some training genuinely is one-off. |
| Subscription lapses mid-course | Access falls back to a paid enrollment if one exists; otherwise the course closes but progress and any issued certificate survive. |
| Badge expired | Hidden from the public profile. Listing, bookability and existing bookings are untouched. |
| Provider course bought on the couple tier | Rejected at enrollment. |
| Client course requested through the provider catalogue | Not listed; the catalogue filters on `audience`. |

## Testing

- **Named regression test:** `credentialLabel` returns `CONTINUING_EDUCATION` only when both accreditation fields are present, table-driven across all four combinations including empty strings.
- **Named regression test:** a training record's `credentialLabelAtCompletion` is never recomputed from the live course — changing the course's accreditation afterwards leaves existing records unchanged.
- Access predicate: subscription only, enrollment only, both, neither.
- Badge currency: an unexpired record confers a badge, an expired one does not, a record with no expiry always does.
- Expiry arithmetic: `expiresAt` is `completedAt` plus `validityMonths`, and null when the course sets none.
- A `PROVIDER` course on the couple tier is rejected; a `CLIENT` course is unaffected.
- The provider catalogue returns no `CLIENT` courses and vice versa.

## Migration sequence

Two migrations, matching the phases:

1. `add_provider_training` — `Course` gains `audience`, accreditation fields, `contactHours`, `validityMonths`; `couplePriceCents` becomes nullable; `counselor_training_records` is created; enums `CourseAudience`, `CredentialLabel`.
2. `add_training_subscriptions` — `training_subscriptions`; enum `TrainingSubscriptionStatus`.

`npm run db:check` after each.

## Phasing

**F1** — audience, accreditation labelling, training records, badge, single purchase. Launchable: counselors can buy and complete training and earn a badge.

**F2** — the annual subscription with full ROSCA handling, reusing C2b's module.

## Dependencies the implementer cannot create

Stripe credentials, as throughout. An accrediting body's provider number, which is a business process — the schema is ready for it and the label flips on one row update.
