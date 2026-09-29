# MyVow Phase 2 — Coach Course Builder + Dashboard Corrections

**Date:** 2026-09-28
**Source brief:** owner's "course building integration" brief (AI Course Builder Integration Plan
+ client/coach dashboard corrections).
**Read first:** `2026-09-24-roadmap-and-handoff.md` — its nine global rules apply to every slice here
unchanged (plans.ts gating, all AI through `src/lib/ai/agents.ts`, identity via `getIdentity`,
Stripe for money, shared components, hand-written migrations, tests, typecheck, no weakening
other work).

## Owner decisions (2026-09-28)

| Question | Decision |
|---|---|
| Delivery | One branch + PR per slice |
| Where it runs | Cloud session, continues while the owner's machine is off |
| Live audio/video (prayer circles, live testimony) | **LiveKit** (self-host or LiveKit Cloud via env) |
| H5P | **Native React activity renderers** stored in our own JSON model, plus an **H5P-format JSON export** layer. No H5P/PHP server. Counsellors never see H5P internals. |

## Architecture reconciliation (brief vs. repo)

The brief names NestJS, S3 and OpenAI/Claude/Gemini. The repo is Next.js 15 (route handlers +
server components), Prisma/Postgres, Azure Blob (moving to Supabase Storage in Slice 8), and all
models served through Together AI (Llama 3.1) behind `src/lib/ai/agents.ts`. Building a second
backend would duplicate auth, RLS, PHI handling and payments, so each brief "module" maps onto the
existing stack:

| Brief | Implemented as |
|---|---|
| NestJS modules (Courses, Sections, Lessons, Activities, AI, Publishing…) | `src/lib/course-builder/*` domain modules + `src/app/api/coach/courses/**` route handlers |
| PostgreSQL schema | Prisma models `CoachCourse`, `CoachCourseSection`, `CoachCourseLesson`, `CoachCourseActivity`, `CoachCourseAiJob`, `CoachCourseReview`, `CoachCourseEnrollment`, `CoachCourseProgress` |
| TipTap | Existing TipTap v3 (`chore/tiptap-v3`) + custom counselling nodes (Reflection, Journal Prompt, Counselling Note, Worksheet, Homework, Assignment, Learning Objective, Callout) |
| React Flow outline | Dependency-free outline graph (tree + drag/drop reorder, duplicate, delete, expand/collapse). React Flow can be layered on later; the data model does not change. |
| H5P | `src/lib/course-builder/h5p-export.ts` maps our activities to H5P `content.json` (QuestionSet, Essay, DocumentationTool, InteractiveVideo, Flashcards, InteractiveBook) |
| AI workers / BullMQ | `CoachCourseAiJob` table as a durable job queue, drained by the existing cron route pattern (`/api/cron/*`, `CRON_SECRET`). No Redis dependency added. |
| OpenAI/Claude/Gemini | Together AI via `agents.ts` (repo rule 2). Degrades gracefully without `TOGETHER_API_KEY`. |
| S3 buckets | Existing storage wrapper; course media under a `courses/` prefix |
| SCORM | Export layer reads Course JSON — later slice, model already supports it |

## Slices (build in order, one PR each)

| # | Branch | Scope |
|---|---|---|
| 9 | `slice-9-course-builder` | Coach course builder on **My Courses**: schema + migration, CRUD for course → section → lesson → activity (reorder/duplicate/delete), outline builder UI, TipTap editor with counselling blocks, native activity editors (quiz, reflection, journal, worksheet, assignment, video, flashcards), Course JSON import/export, H5P export, preview. |
| 10 | `slice-10-course-ai` | AI orchestrator: Planner, Lesson Writer, Quiz, Reflection, Worksheet, Reviewer (reading level, tone, medical-safety, consistency) agents in `agents.ts`; durable job table + cron drain; "Generate course from prompt", "Rewrite (Professional/Simple/Teen/Parent/Clinician)", "Generate quiz/reflection/homework/worksheet". |
| 11 | `slice-11-course-publishing` | Publishing pipeline Draft → Submitted → AI validation → Admin review → Published; admin review queue; student player with progress tracking; coach-sold checkout via Stripe Connect destination charges (existing platform fee); coach sees enrolments/revenue. |
| 12 | `slice-12-client-fixes` | Journal Weekly Check-In works; "ChatRestore Safe Community" → "Myvow Safe Community"; remove Events from client dashboard; Settings → Orders becomes a full transaction log; prominent Upgrade buttons; fix the 8 pre-existing `tsc` errors; media upload path-traversal fix. |
| 13 | `slice-13-community-forum` | Discord-style Community: safe rooms (Healing from Divorce, Healing From Strange Woman, My Husband Is Cheating, There Shall Be None Barren + existing), per-room threads, create/edit/delete own posts, like/unlike, comment, follow, repost, image/video/article attachments, AJAX autocomplete search, "my posts" stats, external-link stripping policy. Coaches keep their own forum + this general one. |
| 14 | `slice-14-friends-invites` | Share/invite links (WhatsApp, Facebook, X, LinkedIn, Web Share "More…", "From contacts" via device `sms:` so the sender's own plan pays), referral landing on register, "invited by" shown, automatic mutual friendship, inviter notification. |
| 15 | `slice-15-groups` | Groups become paid (plans.ts `community_groups` → STANDER), admin-approved group application form (leader, venue, ZIP, ≥5 members same/near ZIP, meeting schedule, program activities), 50-state directory with contact + meeting times, online/offline, member feeds, share-to-group, tag group on posts/articles, friends-in-group count, leave group, notifications (in-app + email + web push), member context menu (chat, block, remove, share media), friend chat with images/video/audio + voice messages. |
| 16 | `slice-16-prayer-circles-live` | Prayer circles online via LiveKit (audio/video + chat), day/time schedule, 100-member cap, leader reward at 100, invites, recordings: replay link in feed for 7 days, archived after 30, 30-day activity feed. |
| 17 | `slice-17-blog-ai` | Paid AI writer (word count, article type) + AI image creator (Together FLUX) with insert-into-article. |
| 18 | `slice-18-testimonials-video` | Upload or record video testimony, live testimony session with invited friends (LiveKit), recording link shared with attendees, submit to MyVow; platform-wide external-link stripping (links shown as text only, never unfurled). |
| 19 | `slice-19-meet-your-coach` | "Meet Your Coach" in client sidebar: in-dashboard marketplace browse/review/book/pay; after a booking, "Login to your coaching dashboard" link routes to the coach-specific student dashboard. |
| 20 | `slice-20-coach-schedule` | Coach My Schedule: weekly availability, time-off, add appointments, month/week/day calendar of bookings, per-day client list with times, timezone-aware. |
| 21 | `slice-21-coach-forum-settings` | Coach **Settings → My Forum** section (strengthens the existing coach-forum v1, `CoachForum`/`coach-forum/*`): a coach can **enable/disable** their forum page (some won't want one — the "My Forum" nav item and public forum page hide when off), and customise **name, logo, slogan, contact, brand colors**, plus manage feature toggles already in the model (e.g. `postApprovalRequired`). New `CoachForum` fields: `isActive`, `logoMediaId`, `slogan`, `contactInfo`, brand color(s); logo via the presigned object store. Distinct from the public Covenant community (Slice 13). |

## Production rules specific to this phase
- No hard-coded fees, prices, keys, URLs or reward amounts in feature code: money comes from the
  existing pricing/fee modules or admin-editable rows; secrets from env, read lazily.
- AI output is always a **draft** a human (coach/admin) accepts; the Reviewer agent never
  auto-publishes and the medical-safety check blocks submission until resolved or overridden by
  an admin with a recorded reason.
- User-generated HTML is never rendered raw: TipTap JSON is rendered through an allow-listed
  node renderer; external links are displayed as text (owner's link policy).
- Every new route: session check, ownership check, zod validation, rate-limit where user-facing.
