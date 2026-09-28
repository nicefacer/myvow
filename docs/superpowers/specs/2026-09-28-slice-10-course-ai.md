# Slice 10 — Course AI (Planner, Writer, activity agents, Reviewer)

Read `2026-09-28-phase-2-roadmap.md` and `2026-09-28-slice-9-course-builder.md` first.
Branch: `slice-10-course-ai` (stacked on `slice-9-course-builder`).

## What ships

- **Generate a course** (My Courses → *Generate with AI*): describe the course, audience,
  sections and lessons per section → the **Planner** proposes an outline → the coach edits
  titles, removes/adds lessons, picks which activities to draft and lesson length → *Build*.
  The course is created immediately; the **Lesson Writer** and activity agents fill it in the
  background while the builder shows progress (cancel any time). The course is locked for
  edits while it builds.
- **Draft with AI** on any lesson: lesson content (from the title and summary), then Quiz,
  Reflection, Journal, Worksheet, Homework or Flashcards drafted *from the lesson's content*.
- **AI rewrite** in the editor toolbar: select text → Professional, Simple English, Teen,
  Parent or Clinician version. Undo restores the original.
- **AI review** (course details): reading level (Flesch-Kincaid, in code), **scripture
  references checked against the Bible corpus** (reusing the sermon scanner, fails closed),
  and model-judged grammar, tone, medical safety, accuracy and consistency. Findings link to
  the activity.

## Rules

1. Every model call is in `src/lib/ai/agents.ts` (repo rule 2), on Together/Llama 70B, with a
   shared safety charter: no diagnosis or medication, not therapy, never advise staying in an
   unsafe situation, scripture by reference only.
2. Model output is untrusted: parsed with `ai-schemas.ts`, converted into the same structures
   a coach writes (TipTap JSON via our own converter — never model HTML), then validated by
   the Slice 9 rules. One retry with the validation error fed back; then a clear failure.
3. No key → the AI tools say "not available" (503). There is no placeholder content.
4. Everything the AI writes is stored `aiDraft = true`; readiness blocks review until the coach
   has opened and saved each draft.
5. **Queue**: `coach_course_ai_jobs` is the durable queue and the usage ledger. Long jobs are
   checkpointed per step and leased (`FOR UPDATE SKIP LOCKED`), started right after the request
   via `next/server` `after()` and resumed by `POST /api/cron/course-ai-jobs` every minute
   (systemd unit shipped). A failed step is retried once, recorded, and the build carries on.
6. **Quotas** per coach per rolling 24h, counted from the ledger:
   `COURSE_AI_DAILY_BUILDS` (5), `COURSE_AI_DAILY_REVIEWS` (20), `COURSE_AI_DAILY_ACTIONS` (200).
   Reading-level targets: `COURSE_READING_GRADE_GENERAL` (8), `COURSE_READING_GRADE_PROFESSIONAL` (14).

## Migration

`20260928120000_coach_course_ai` — `coach_course_ai_jobs` + two enums, progress/attempt CHECKs.

## Tests

Unit: schemas/converters, readability, agents (charter, JSON mode, timeout, retry, failure),
scripture check, routes (503/502/validation/cron), wizard UI, builder UI. Integration (real
Postgres, model mocked): build across runs with checkpoint/lease, partial failure, cancel,
single-activity drafting, quota, failed-action ledger, review with real scripture check.
