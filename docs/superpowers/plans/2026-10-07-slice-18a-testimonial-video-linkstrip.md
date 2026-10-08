# Slice 18a -- Video testimonials + silent link-stripping Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add pre-recorded video to the platform `Testimonial` wall AND coach `CoachTestimonial`s, and silently strip external links from testimonial text -- no new infra.

**Architecture:** a pure `stripLinks` util; a `testimonial-video` object-store purpose (author-scoped upload, approval-gated read); `videoMediaId` columns on both models; the submit path strips links + accepts a validated video; the wall + coach profile render the video.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest, the `src/lib/storage` object store.

## Global Constraints
- Strengthen testimonials v1 -- do not rebuild. The submit/moderation/wall flow stays; we add fields + stripping + video.
- Link-stripping is SILENT (remove the URL entirely, no marker), server-side, before save.
- `testimonial-video`: scope `author` (scopeId = uploader userId); readable by the owner always, else ONLY when an APPROVED `Testimonial` or published `CoachTestimonial` references it as `videoMediaId`.
- Migration additive (strip the pgvector `sermon_chunks_embedding_idx` drop); both models already residency-classified (columns only); apply to `myvow_test` + `byhigm`; never `prisma migrate dev`. Plain ASCII.
- Postgres Docker `myvow-pg` on localhost:5433 (postgres/postgres); shadow `myvow_shadow`. Integration tests: node env, repoint `DATABASE_URL` to myvow_test before importing `@/lib/prisma`, `export {}`; run with `--runInBand --testPathIgnorePatterns '\.claude/'`.

---

## Task 1: `stripLinks` util
**Files:** Create `src/lib/text/strip-links.ts`; Test `__tests__/strip-links.test.ts`.
**Produces:** `export function stripLinks(text: string): string`.

- [ ] **Step 1 (RED):** `__tests__/strip-links.test.ts` (plain unit, no DB):
  - `stripLinks('visit https://evil.test/x now')` -> `'visit now'` (collapsed single spaces, trimmed).
  - removes `http://a.com`, `https://a.com/b?c=1`, `www.a.com`, bare `foo.com/bar`, `mailto:x@y.com`, `javascript:alert(1)`, `data:text/html,...`.
  - leaves ordinary prose untouched incl. sentence punctuation and a decimal like `3.5` and `e.g.` (do NOT treat `3.5`/`e.g.` as domains -- require a known-ish TLD or a scheme/www prefix).
  - a link-only input -> `''`.

```ts
expect(stripLinks('see www.spam.io/deal!!')).toBe('see !!')
expect(stripLinks('I rate it 3.5 stars, e.g. great')).toBe('I rate it 3.5 stars, e.g. great')
```

- [ ] **Step 2: Implement** `stripLinks`: regex-remove (in order) scheme URLs (`\b(?:https?|mailto|javascript|data):[^\s]+`), `www\.[^\s]+`, and bare `\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\.(?:com|org|net|io|co|app|gov|edu|info|me|us|online|dev)\b(?:/[^\s]*)?` (case-insensitive) -- a conservative TLD allow-list so `3.5`/`e.g.` are safe. Collapse `\s{2,}` -> single space; trim.

- [ ] **Step 3:** `npx jest strip-links --runInBand` green; `npx tsc --noEmit`. Commit `feat(testimonials): stripLinks util (silent URL removal)`.

---

## Task 2: Schema columns + migration + testimonial-video media purpose
**Files:** Modify `prisma/schema.prisma` (both models), `src/lib/storage/media-policy.ts`, `src/lib/storage/media-service.ts` (`canReadMedia`); Create migration `prisma/migrations/20261008140000_testimonial_video/migration.sql`; Test `__tests__/testimonial-video-media.integration.test.ts`.

- [ ] **Step 1:** Add `videoMediaId String?` to `Testimonial` and to `CoachTestimonial` in `prisma/schema.prisma`.
- [ ] **Step 2: Generate migration** (NOT `migrate dev`):

```bash
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "postgresql://postgres:postgres@localhost:5433/myvow_shadow" --script \
  > prisma/migrations/20261008140000_testimonial_video/migration.sql
```
Delete any `DROP INDEX "sermon_chunks_embedding_idx";` line. Expect two `ALTER TABLE ... ADD COLUMN "videoMediaId"` statements (nullable).

- [ ] **Step 3: Apply + generate:**
```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/myvow_test" npx prisma migrate deploy
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/byhigm"     npx prisma migrate deploy
npx prisma generate
```

- [ ] **Step 4: media-policy.ts** -- add `'testimonial-video'` to the `MediaPurpose` union and a MEDIA_PURPOSES entry:
```ts
  'testimonial-video': {
    prefix: 'testimonial-videos',
    types: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' },
    defaultMaxBytes: 200 * 1024 * 1024,
    envVar: 'MEDIA_MAX_TESTIMONIAL_VIDEO_BYTES',
    scope: 'author',
  },
```
(No scope-union change: `author` already exists.)

- [ ] **Step 5: media-service.ts `canReadMedia`** -- add a branch (owner already handled above):
```ts
  if (media.purpose === 'testimonial-video') {
    const [t, c] = await Promise.all([
      prisma.testimonial.findFirst({ where: { videoMediaId: media.id, status: 'APPROVED' }, select: { id: true } }),
      prisma.coachTestimonial.findFirst({ where: { videoMediaId: media.id, isPublished: true }, select: { id: true } }),
    ])
    return Boolean(t || c)
  }
```

- [ ] **Step 6 (RED->GREEN): Test** `__tests__/testimonial-video-media.integration.test.ts`: create a user + a READY `testimonial-video` MediaObject (scopeId = user id). `canReadMedia(null, media)` false and `canReadMedia(otherViewer, media)` false while no approved referrer exists; `canReadMedia(owner, media)` true; after creating an APPROVED `Testimonial` with `videoMediaId = media.id`, `canReadMedia(otherViewer, media)` true; same via a published `CoachTestimonial`.

- [ ] **Step 7:** `npx jest testimonial-video-media --runInBand --testPathIgnorePatterns '\.claude/'`; `npx tsc --noEmit`; `migrate diff --exit-code` (only the pgvector artifact). Commit `feat(testimonials): videoMediaId columns + testimonial-video media purpose (approval-gated read)`.

---

## Task 3: Submit path + link-stripping + coach helper
**Files:** Modify `src/app/api/testimonials/route.ts`; Create `src/lib/testimonials/coach-testimonials.ts` (`createCoachTestimonial` helper); Test `__tests__/testimonial-submit.integration.test.ts`.
**Consumes:** T1 `stripLinks`, T2 columns/purpose.

- [ ] **Step 1 (RED):** extend/author `__tests__/testimonial-submit.integration.test.ts`: POST with a `videoMediaId` the caller owns (testimonial-video, READY) persists it; a foreign owner / wrong purpose / PENDING media -> 400; `title`+`body` have links removed on save (assert the stored row has no URL); a body that is ONLY a link and no video -> 400; a body that is only a link WITH a video -> 201 (empty body allowed). `createCoachTestimonial({ profileId, body, authorLabel, videoMediaId? })` strips links from `body` and persists (owner-gating is the caller's job; the helper just strips + writes).

- [ ] **Step 2: Implement.** In `route.ts` POST: add `videoMediaId: z.string().uuid().optional()` to the body schema. After zod parse, if `videoMediaId` present, load the MediaObject and 400 unless `ownerUserId === user.id && purpose === 'testimonial-video' && status === 'READY'`. Compute `title = stripLinks(parsed.title ?? '')` (null if empty) and `body = stripLinks(parsed.body)`. If `!body && !videoMediaId` -> 400 `'Add a few words or a video.'`. Store `videoMediaId`. Keep moderation + `authorDisplayName` logic. `GET` select: add `videoMediaId` to both the wall and `?mine` selects. Create `src/lib/testimonials/coach-testimonials.ts` with `createCoachTestimonial` (strips `body` via `stripLinks`, writes a `CoachTestimonial`).

- [ ] **Step 3:** `npx jest testimonial-submit --runInBand --testPathIgnorePatterns '\.claude/'`; `npx tsc --noEmit`. Commit `feat(testimonials): video submit + silent link-strip on title/body + coach helper`.

---

## Task 4: Render video on the wall + coach profile
**Files:** Modify `src/components/testimonials/TestimonialsWall.tsx`, `src/lib/coach-directory.ts` (`toListing` maps `videoMediaId`), `src/components/coach/CoachProfileView.tsx` (testimonials section); Test `__tests__/testimonials-wall-video.test.tsx` (jsdom).

- [ ] **Step 1 (RED):** `__tests__/testimonials-wall-video.test.tsx`: given a testimonial with `videoMediaId`, the wall renders a `<video>` whose source is `/api/media/objects/<id>`; given one without, it renders the text/image and no `<video>`.
- [ ] **Step 2: Implement.** In `TestimonialsWall`, when an item has `videoMediaId`, render `<video controls preload="metadata" src={'/api/media/objects/' + videoMediaId} />` (keep text/title below it). In `coach-directory.ts toListing`, map `videoMediaId` into each testimonial object (type + mapping). In `CoachProfileView` testimonials section, render the same `<video>` when a testimonial carries `videoMediaId`.
- [ ] **Step 3:** `npx jest testimonials-wall-video --runInBand --testPathIgnorePatterns '\.claude/'`; `npx tsc --noEmit`. Commit `feat(testimonials): render video on the wall and coach profile`.

---

## Final verification
- [ ] `npx jest strip-links testimonial coach-directory --runInBand --testPathIgnorePatterns '\.claude/'` green; `npx tsc --noEmit` clean; `migrate diff --exit-code` only pgvector; migration on both DBs.
- [ ] Do NOT push. Controller merges to local main.

## Spec coverage
- stripLinks (T1); videoMediaId columns + testimonial-video purpose + approval-gated read (T2); video submit + link-strip + coach helper (T3); render (T4). 18b/18c (live sessions, egress) out of scope.
