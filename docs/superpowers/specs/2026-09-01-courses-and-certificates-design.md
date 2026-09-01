# Digital Courses & Certificates of Completion

**Date:** 2026-09-01
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem D. Depends on C2a (the discount engine), merged.

## Problem

Most churches require couples to complete pre-marital preparation before agreeing to marry them. That is a large, recurring, preventative market sitting upstream of the crisis counseling the platform already serves — and the artefact the church actually wants is a certificate it can trust.

Two things follow. The course has to be worth taking, and the certificate has to be worth believing.

## Non-goals

Flutterwave and Paystack are not implemented; the schema carries currency so African pricing needs no migration later. Course authoring is admin-side seeding rather than a rich editor — a WYSIWYG for a handful of curated courses is work with no return yet. Counselor-authored courses are out of scope: these are platform curriculum.

## Design decisions

**1. Courses are platform-sold, not marketplace.** No counselor delivers them, so nothing is held, nothing is disputed over delivery, and no escrow is involved. Purchases use the existing direct-charge checkout. This removes the entire C1 machinery from the path.

**2. Course progress is not PHI.** Pre-marital education is not healthcare. It does not sit under the regime governing `CounselingSession`, and treating it as though it did would be over-building. The *certificate* is different: it reveals that a named couple undertook marriage preparation, which is why its delivery is authorized per-send.

**3. Two price tiers, one enrollment.** `singlePriceCents` and `couplePriceCents` on the course; `seatCount` of 1 or 2 on the enrollment. A couple-tier enrollment may invite a partner, who gets their own login and their own progress against the same enrollment. This matches how couples actually behave — one spouse is usually more engaged, and sometimes only one ever logs in.

**4. Objective questions score deterministically; the AI never decides pass or fail.** Pass/fail arithmetic must be reproducible and re-runnable. When a church relies on a certificate to marry a couple, "the AI said so" is not an answer to a disputed result, and model drift would silently change who passes. The AI's contribution is a draft assessment of reflection answers, which a human reads.

**5. A named human approves every certificate.** This was chosen over auto-issuance with its throughput cost understood. The upside is real: a person attesting that a couple completed marriage preparation is materially more defensible to a church than a machine-issued document. The cost is roughly fifty reviews per working day at a thousand couples a month, so the queue is designed for a few seconds per review — objective score precomputed, AI draft pre-filled, one-click approve. A confidence threshold could later auto-approve clean passes without redesign, because the data is already recorded.

**6. Certificate delivery is authorized per send.** The couple names the recipient and authorizes that specific send, recorded with timestamp and IP as its own row — the same evidence pattern as `EngagementConsent`. Nothing is disclosed to anyone not named at the moment of naming. Download-and-hand-over is offered alongside.

**7. Verification reveals only the certificate face.** A public endpoint lets a minister confirm a certificate is genuine — without it the credential is worth nothing. It must not become a lookup tool for whether a given person did marriage counseling, so it is keyed on the unguessable certificate token and returns nothing that is not already printed on the document.

## Architecture

```
Buy (single or couple tier) ──▶ direct platform charge, no escrow
        │                        discount engine reused, ownerType PLATFORM/CHURCH
        ▼
CourseEnrollment (seatCount 1 or 2)
        │
        ├─ couple tier: invite partner ──▶ own login, own progress
        ▼
CourseModule ─▶ CourseQuestion
        ├─ OBJECTIVE   ──▶ scored against a stored key, deterministic
        └─ REFLECTION  ──▶ AI drafts an assessment, never auto-fails
        │
        ▼  all modules complete
CertificateReview (PENDING)
        │
        ▼  a named staff or admin approves
Certificate  ──┬──▶ download
               └──▶ authorized send to a named minister
                        │
                        ▼
              public verification by token
```

### Data

**`Course`** — `slug` (unique), `title`, `description`, `singlePriceCents`, `couplePriceCents`, `currency`, `passMarkBps`, `isPublished`.

`passMarkBps` in basis points, following the money convention rather than introducing a second percentage style.

**`CourseModule`** — `courseId`, `position`, `title`, `bodyMarkdown`. Content rendered with the existing `react-markdown`.

**`CourseQuestion`** — `moduleId`, `position`, `kind` (`OBJECTIVE` / `REFLECTION`), `prompt`, `options` (JSON, objective only), `correctOptionIndex` (objective only), `points`.

**`CourseEnrollment`** — `courseId`, `purchaserSubjectId`, `partnerSubjectId?`, `seatCount`, `tier` (`SINGLE` / `COUPLE`), `paidCents`, `currency`, `gatewayPaymentRef` (unique), `status` (`PENDING_PAYMENT` / `ACTIVE` / `COMPLETED`), `partnerInviteEmail?`, `partnerInviteToken?`, `partnerAcceptedAt?`.

Keyed on **`subjectId`**, consistent with every other ledger.

**`CourseProgress`** — `enrollmentId`, `subjectId`, `moduleId`, `completedAt`. One row per person per module, so each partner's progress is separate.

**`CourseAnswer`** — `enrollmentId`, `subjectId`, `questionId`, `selectedOptionIndex?`, `freeText?`, `isCorrect?`, `pointsAwarded`. Objective answers carry `isCorrect`; reflection answers do not.

**`CertificateReview`** — `enrollmentId` (unique), `objectiveScoreBps`, `aiDraftAssessment` (encrypted), `aiModelVersion`, `status` (`PENDING` / `APPROVED` / `REJECTED`), `reviewedByUserId?`, `reviewNote?`, `reviewedAt?`.

`aiDraftAssessment` is encrypted: reflection answers about a couple's marriage expectations are sensitive even though they are not PHI.

**`Certificate`** — `enrollmentId` (unique), `token` (unique, 32 random bytes hex), `contentHash`, `recipientNames`, `courseTitle`, `completedOn`, `issuedAt`.

**`CertificateDelivery`** — `certificateId`, `recipientName`, `recipientEmail`, `authorizedBySubjectId`, `authorizedAt`, `ipAddress?`, `sentAt?`. Append-only in spirit; one row per authorized send.

### Scoring

`scoreObjective(answers, questions)` is pure: sum of points awarded over points available, in basis points, compared against `passMarkBps`. Reflection questions contribute no points and cannot fail anyone.

A course with no objective questions passes on module completion alone — deliberate, so a purely reflective curriculum is expressible without a sham quiz.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Payment never confirms | Enrollment stays `PENDING_PAYMENT`; no modules open. |
| Partner never accepts the invite | The purchaser completes alone. The certificate names only them. |
| Partner invited on a single-tier enrollment | Refused: the tier bought one seat. |
| Couple completes but review is pending | No certificate exists. The couple sees "awaiting review", not a broken download. |
| Reviewer rejects | No certificate. The note is shown to the couple so they know what to redo. |
| AI draft unavailable | Review proceeds with objective score and raw answers. The draft is an aid, never a gate. |
| Verification token guessed | 32 random bytes; not enumerable. Returns only the certificate face. |
| Minister email mistyped | The delivery row records what was authorized; the couple can authorize another send. Nothing is retracted, because nothing was sent to the intended person. |
| Two people answer the same question | Separate rows per `subjectId`; each partner is scored on their own answers. |

## Testing

- **Scoring is pure and exhaustively tested**: points sum correctly, pass mark boundary at exactly the threshold passes, reflection questions never affect the outcome, a course with no objective questions passes on completion.
- **Named test**: an enrollment with a pending review has no certificate, and the download route refuses.
- **Named test**: certificate verification returns only the fields printed on the document — asserted against an explicit allowed key set, the same way the triage payload is pinned.
- Partner invite: refused on a single tier, accepted once on a couple tier, not reusable.
- Delivery authorization records the named recipient; a send to an unnamed address is not expressible.
- Discount engine reuse: a `PLATFORM` code applies to a course; a `COUNSELOR` code does not.
- Route authorization: only an enrolled subject may answer or view progress; only staff or admin may review; verification is public.

## Migration sequence

Two migrations, matching the phases:

1. `add_courses` — `courses`, `course_modules`, `course_questions`, `course_enrollments`, `course_progress`, `course_answers`; enums `CourseTier`, `CourseQuestionKind`, `EnrollmentStatus`.
2. `add_certificates` — `certificate_reviews`, `certificates`, `certificate_deliveries`; enum `CertificateReviewStatus`.

`npm run db:check` after each.

## Phasing

**D1** — courses, both pricing tiers, enrollment and partner invite, modules, questions, progress, objective scoring. Launchable as a course product without the credential.

**D2** — AI draft assessment, the review queue, certificate issuance, public verification, authorized delivery.

## Dependencies the implementer cannot create

Stripe credentials, as with C. Course content itself: the seed carries one worked example course so the flow is exercisable end to end, but real curriculum is yours to write.
