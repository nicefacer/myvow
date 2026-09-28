# Coach "My Trainings" — certifications & awards (design)

Date: 2026-09-28
Status: Approved for implementation ("proceed")
Scope: One slice. Last of the four-part coach-dashboard request
(My Services done; My Forum done; My Trainings here).

## Goal

Rename the coach "Training" page to "My Trainings" and let a coach upload their
own **certifications** and **awards** (with an optional proof file), managed
here and surfaced on their public profile — alongside the existing platform
vetting training, completed records and badge, which stay as they are.

## Non-negotiables (liability)

- Coach-supplied credentials are **self-reported** and must never be presented as
  platform-verified. Each carries `verified` (default false); the public profile
  labels unverified ones "Self-reported" and only shows a "Verified" mark when an
  admin has set `verified = true`. This mirrors how real verification already
  works (`Counselor.isApproved`, the training badge).
- Proof files go through the existing `MediaObject` pipeline; a coach can only
  upload to and attach files on their own profile.
- No hardcoded issuer lists or claims.

## Data model

### enum `CoachCredentialKind { CERTIFICATION, AWARD }`

### `CoachCredential` (REGIONAL)
- `id`, `profileId` -> CoachProfile (cascade)
- `kind CoachCredentialKind`
- `title` (required), `issuer?`, `issuedOn? DateTime`, `expiresOn? DateTime`
- `referenceId?` (credential/licence number), `description?`
- `mediaObjectId? @db.Uuid` -> MediaObject (SetNull) — optional proof (image/pdf)
- `verified Boolean @default(false)` — admin-set; never by the coach
- `isPublished Boolean @default(true)` — show on the public profile
- `sortOrder Int @default(0)`, `createdAt`, `updatedAt`
- @@index([profileId, sortOrder])

Reverse relations: `CoachProfile.credentials`, `MediaObject.credential` (or none;
use a plain nullable FK). Migration via the shadow-db path; residency-classified.

## Media

New purpose `coach-credential-file` (jpg/png/webp + pdf), scope `coach-profile`,
`scopeId = profileId`:
- upload authorized when the profile's `userId` is the caller;
- public read when the owning profile `isPublished`, else owner only.
(`mediaKey` already accepts a cuid scopeId.)

## Library (`src/lib/coach-credentials/`)

- `credentials.ts` — owner-scoped CRUD: `listCredentials(profileId)`,
  `createCredential`, `updateCredential`, `deleteCredential`, `attachProof`
  (validates the MediaObject is READY, owned, scoped to the profile). Ordering,
  validation (title required; expiresOn after issuedOn when both set).
- `public.ts` — `getPublishedCredentials(profileId)` for the profile page.

## APIs (`/api/coach/credentials`)

Reuse the coach-products http helper pattern (actor / rate-limit / parse; owner
resolved from CoachProfile; non-owner -> 404):
- `GET|POST /api/coach/credentials`
- `PATCH|DELETE /api/coach/credentials/[credentialId]`
- `POST /api/coach/credentials/[credentialId]/proof` — attach a completed upload
Media purpose added to media-policy; upload via the existing `/api/media/uploads`.

## UI

`/coach/provider-dashboard/training` (route kept; nav label + heading ->
"My Trainings"): the existing badge / completed / available sections stay, and a
new **"My certifications & awards"** section lists the coach's credentials with
add / edit / delete and a file upload for proof.

Public: `/meet-your-coach/[handle]` gains a **"Credentials & Awards"** section
(additive) showing published credentials with issuer, dates, a Self-reported /
Verified label, and a proof thumbnail/link when present.

## Testing

Unit: credential validation (title required, date order), kind guard.
Integration: owner CRUD + isolation (coach B cannot edit coach A's credential ->
404); attachProof rejects a foreign/incomplete MediaObject; public loader
returns only published; media-policy new purpose.

## Build staging (commits on main)

1. Schema + migration + residency + lib + media purpose + unit tests.
2. APIs + integration tests.
3. Coach UI (rename + credentials section) + public profile section.

## Out of scope (flagged)

- Admin verification UI to flip `verified` (the flag exists and the public page
  honours it; the admin surface is a follow-up).
- Expiry reminders/notifications.
