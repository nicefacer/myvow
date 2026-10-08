# Slice 18a -- Video testimonials + silent link-stripping

**Date:** 2026-10-07
**Read first:** testimonials v1 (`Testimonial` + `CoachTestimonial` models, `src/app/api/testimonials/route.ts`,
`src/components/testimonials/TestimonialsWall.tsx`, admin moderation routes), the object store
(`src/lib/storage/{media-policy,media-service}.ts`; the `chat-video` purpose + the coach-product
approval-gated `canReadMedia` branch to mirror), Slice 17 `blog-ai-image` (public media precedent).

First of three sub-slices of Slice 18 (18b = live LiveKit testimonial sessions with invite-friends-to-watch;
18c = LiveKit egress to persist the live recording). 18a adds NO new infra.

## What testimonials v1 does (preserve)
- Platform `Testimonial` wall: member submits text (title?/body 20-5000/imageUrl?/anonymous) via
  `POST /api/testimonials` -> PENDING -> admin approves -> public wall (`GET`, APPROVED). AI
  `moderateTestimonial` leaves an admin advisory note only.
- `CoachTestimonial` (profileId/body/authorLabel/isPublished): per-coach storefront quotes shown on the coach
  profile (`coach-directory.ts toListing`). No submit flow today (seed/profile data).
- Surfaces: `TestimonialsWall`, admin moderation API, ambassador/client/staff dashboard pages.

## Owner decisions
- Add video to BOTH the platform wall AND coach testimonials.
- External links are stripped SILENTLY (removed entirely, no marker).
- (18 overall: upload + live + save-recording; 18a is the upload + link-strip foundation.)

## What ships (18a)

### 1. Models
- `Testimonial`: add `videoMediaId String?`.
- `CoachTestimonial`: add `videoMediaId String?`. (Both already residency-classified -- columns only.)
- Migration additive; strip the pgvector drop; apply to both DBs.

### 2. Link-stripping util -- `src/lib/text/strip-links.ts`
`stripLinks(text: string): string`: silently remove URLs -- `http(s)://...`, `www....`, and bare
`domain.tld[/...]` tokens (common TLDs), plus `mailto:`/`javascript:`/`data:` schemes -- collapsing leftover
double spaces. Pure, unit-tested. Does NOT touch non-link text. This is distinct from `sanitizeCommunityText`
(which strips HTML angle-bracket markup); link-stripping composes with it where both apply.

### 3. Video media purpose -- `testimonial-video`
Add to `MEDIA_PURPOSES` (`media-policy.ts`): prefix `testimonial-videos`, types `video/mp4|webm|quicktime`
(mirror `chat-video`), default max ~200MB, env `MEDIA_MAX_TESTIMONIAL_VIDEO_BYTES`, scope `author`
(scopeId = the uploader's own userId; `assertCanUploadTo` already handles `author`). Read gate in
`canReadMedia`: the owner always; otherwise readable ONLY if an APPROVED `Testimonial` OR a published
`CoachTestimonial` references this media id as its `videoMediaId` (mirror the coach-product
"public once PUBLISHED" branch -- a lookup by videoMediaId). An unapproved/unreferenced video is private to
its uploader. This keeps a pending (not-yet-approved) video from being world-readable while the public wall
stays readable signed-out.

### 4. Submit path (platform wall)
`POST /api/testimonials`: accept an optional `videoMediaId` (UUID). When present, validate the MediaObject is
owned by the caller, purpose `testimonial-video`, status READY (else 400). Apply `stripLinks` to `title` and
`body` SILENTLY before save (after the existing zod length checks -- note: stripping happens post-validation,
so a body that is only a link becomes empty; if the stripped body is empty AND there is no video, reject 400
"Add a few words or a video."). Store `videoMediaId`. Moderation advisory unchanged. `GET` (wall + ?mine)
returns `videoMediaId` so the client can render the video.

### 5. Coach testimonials
Add `videoMediaId` to `CoachTestimonial` and surface it on the coach profile (`coach-directory.ts toListing`
maps it; the profile view renders a `<video>` when present). Apply `stripLinks` to `body` wherever a
CoachTestimonial is created or edited. If no create/edit path exists yet (today they are seed/profile data),
add a minimal owner-gated `createCoachTestimonial` helper that strips links + accepts an optional
`videoMediaId`, used by the coach profile editor; wire it only if an editor entry exists, else export the
helper for 18b/later and cover it by unit test. (Do NOT build a whole new coach-testimonial CRUD UI here --
that is out of scope; 18a ensures the column + stripping + render exist.)

### 6. Rendering
`TestimonialsWall` and the coach profile testimonials section render a `<video controls preload="metadata">`
(source = `/api/media/objects/<videoMediaId>`) when `videoMediaId` is set, falling back to the existing
text/image rendering otherwise. Video is muted-by-default is NOT required; just `controls`.

## No hard-coding / privacy / safety
Video upload scope = the uploader's own userId (author scope); a not-yet-approved testimonial's video is
private to its uploader (read gate), and becomes public only when the testimonial is APPROVED / the coach
testimonial is published. Link-stripping is server-side and silent. `authorDisplayName`/`authorLabel` stay the
public pen name (no PHI). Plain ASCII only.

## Tests
- `stripLinks`: removes http(s)/www/bare-domain/mailto/js/data; leaves ordinary text and prose punctuation
  intact; collapses the resulting whitespace; a link-only string becomes empty.
- Submit: a testimonial with a `videoMediaId` the caller owns (purpose testimonial-video, READY) persists it;
  a foreign/other-purpose/PENDING media id -> 400; `title`/`body` have links removed on save; a body that is
  only a link with no video -> 400; with a video, an empty stripped body is allowed.
- Media: `canReadMedia` returns false for a `testimonial-video` with no APPROVED/published referrer (non-owner),
  true once an APPROVED Testimonial references it, true for the owner always.
- Component: the wall renders a `<video>` when `videoMediaId` is present and the text/image otherwise.

## Not in scope (18b / 18c)
Live LiveKit testimonial sessions, invite-friends-to-watch, and egress/recording (18b + 18c). A full
coach-testimonial authoring UI. Changes to admin moderation mechanics beyond carrying `videoMediaId` through.
