# Slice 9 — Coach Course Builder (My Courses)

Read `2026-09-28-phase-2-roadmap.md` first. Branch: `slice-9-course-builder`.

## What ships

Coaches build courses on **Coach dashboard → My Courses**:

- **Library** (`/coach/provider-dashboard/courses`): stats, filter by status, search, create
  from scratch, import a Course JSON file.
- **Builder** (`/coach/provider-dashboard/courses/[courseId]`):
  - Outline: Course → Sections → Lessons → Activities, expand/collapse, drag-and-drop
    (reorder within a parent, move lessons across sections and activities across lessons),
    duplicate (deep copy), delete, keyboard move up/down in each row's menu.
  - **Map** view: the whole course as a left-to-right graph (the brief's React Flow view);
    click any node to edit it.
  - Course details: title, subtitle, description, category, audience, learning outcomes,
    price/currency, visibility, cover image, and a **readiness checklist** that links to
    each gap.
  - Activity editors: Lesson (TipTap), Video (upload + transcript + notes + checkpoint
    questions that pause playback), Quiz (multiple choice, multi-select, true/false,
    fill-in-the-blank, pass mark, shuffle), Reflection (prompts + 1–5 self-assessment),
    Journal (private prompts), Worksheet (short/long text, checklist, scale; printable),
    Assignment (instructions, text/file, due days), Flashcards.
  - TipTap editor: headings, lists, checklists, tables, quotes, code, highlight, links,
    image/video upload, and counselling blocks — Reflection, Journal prompt, Facilitator
    note (author-only), Worksheet, Homework, Assignment, Learning objective, Callout.
  - Autosave with optimistic concurrency; save indicator; unsaved-work guard.
  - Export: Course JSON and an **H5P package** (`.h5p`, Interactive Book with QuestionSet,
    Essay, DocumentationTool, InteractiveVideo, Dialogcards).
- **Preview** (`…/[courseId]/preview`): the course exactly as a student sees it, fully
  interactive (quiz scoring, video checkpoints, flashcards, printable worksheets), with
  facilitator notes visible to the author only. Nothing is recorded.

## Design decisions

1. **Our tables are the source of truth; H5P is an export.** `coach_courses`,
   `coach_course_sections`, `coach_course_lessons`, `coach_course_activities`. Kept apart from
   the platform certificate curriculum (`courses`, `course_modules`), which is admin-seeded,
   platform-sold and human-certified.
2. **Rich text is TipTap JSON, never HTML.** `src/lib/course-builder/rich-text.ts` is the
   allow-list; every write is sanitised; the student renderer builds React elements from it.
   HTML is produced only for export (`rich-text-html.ts`), fully escaped.
3. **Link policy.** Links keep their href for the author, but students only ever see the
   linked text — MyVow never shows or unfurls other platforms' content.
4. **Media by id, never URL.** Files live in an S3-compatible bucket
   (`src/lib/storage/object-store.ts`). Browsers upload with a presigned PUT bound to type and
   length; the server HEADs the object before marking it READY; reads go through
   `/api/media/objects/[id]` (access check → 5-minute presigned GET). Keys are built from UUIDs
   and a type-derived extension only. A course can only reference media uploaded for it.
5. **Structure vs readiness.** Drafts may be incomplete (zod structure checks only);
   `readiness.ts` lists what must be finished before review, including unreviewed AI drafts
   (`aiDraft`, used by Slice 10).
6. **Optimistic concurrency.** Every structural write compare-and-sets `coach_courses.version`;
   the client serialises writes so autosave and drag-drop never race each other.
7. **Locking.** Only `DRAFT` and `CHANGES_REQUESTED` courses are editable. Review, publish,
   unpublish and archive transitions arrive in Slice 11.
8. **Access.** Authors: COACH, ADMIN, SUPER_ADMIN (role re-read from the DB each request;
   suspended accounts are refused). Editors: the owner, or ADMIN/SUPER_ADMIN. Everyone else
   gets 404, never 403, so course ids cannot be probed.

## Configuration (all optional except storage for uploads)

| Variable | Purpose | Default |
|---|---|---|
| `OBJECT_STORE_BUCKET`, `OBJECT_STORE_REGION`, `OBJECT_STORE_ACCESS_KEY_ID`, `OBJECT_STORE_SECRET_ACCESS_KEY` | Media storage | required for uploads; without them uploads answer 503 and everything else works |
| `OBJECT_STORE_ENDPOINT`, `OBJECT_STORE_FORCE_PATH_STYLE` | Non-AWS providers (Supabase Storage S3, R2, MinIO) | AWS |
| `MEDIA_MAX_COURSE_IMAGE_BYTES` / `_VIDEO_` / `_FILE_` | Upload ceilings | 10 MB / 2 GB / 25 MB |
| `COURSE_EXPORT_MAX_MEDIA_BYTES` | H5P export media ceiling | 300 MB |
| `COURSE_MAX_PRICE_CENTS` | Typo guard on price | 500000 |
| `NEXT_PUBLIC_COURSE_CURRENCIES` | Currencies coaches may price in | `USD` |

The bucket must be private and allow CORS `PUT` with `Content-Type` from the app origin. The
CSP adds the storage origin automatically (`object-store-origin.ts`).

New cron: `POST /api/cron/media-cleanup` (daily 03:15 UTC, systemd unit shipped) removes
uploads abandoned or rejected more than 24h ago.

## Migration

`20260928090000_coach_course_builder` — five tables, five enums, CHECK constraints (price ≥ 0,
ISO currency, positions/durations/sizes ≥ 0, version ≥ 1). Hand-written in `migrate diff`
shape; verified by rebuilding a scratch database from every migration and running the
integration suite against it. Run `npm run db:check` once with the real engines.

## Tests

Unit: rich text, schemas, structure, readiness, scoring, H5P export, repository rules,
media/storage, routes, renderer, editor, player, builder UI. Integration
(`course-builder.integration.test.ts`, real Postgres): full tree lifecycle, cross-course id
smuggling, locking and DB guards, cascades, Course JSON round trip.

## Not in this slice (by plan)

AI generation (Slice 10); submit/review/publish, enrolments, sales and the enrolled student
player (Slice 11); SCORM export (later — reads Course JSON, no model change).
