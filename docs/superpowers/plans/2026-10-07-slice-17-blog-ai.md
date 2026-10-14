# Slice 17 — Blog AI writer + image Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Checkbox steps.

**Goal:** A paid (STANDER+) AI assistant in the blog editor: generate an article (word count + type) and generate images (Together FLUX -> object store) to insert; replace the mis-filled ai-editor.tsx.

**Architecture:** `writeBlogArticle` in `src/lib/ai/agents.ts`; `src/lib/ai/images.ts` (`generateBlogImage`, `isImageGenConfigured`); `plans.ts` feature `ai_content: STANDER`; media purpose `blog-ai-image`; routes `/api/blog/ai/write` + `/api/blog/ai/image`; AI assist panel replacing `ai-editor.tsx` in BlogHub.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest, Together (OpenAI-compatible `togetherClient()`), existing object-store media service.

## Global Constraints
- ALL model calls through `src/lib/ai/*`; graceful when `TOGETHER_API_KEY` absent -> route 503, never placeholder content.
- Paid gate via `requireFeature(userId, 'ai_content')` (no hard-coded tier). Model ids + quotas from env with defaults.
- Generated images -> object store (author-scoped, media-by-id); never store an external URL.
- AI output is a draft the author edits; blog approval/moderation unchanged. Plain ASCII; routes fail closed (401/paid/quota).

---

## Task 1: AI libs (writer + image) + media purpose + plan gate
**Files:** Modify `src/lib/ai/agents.ts` (+`writeBlogArticle`), `src/lib/plans.ts` (`ai_content: STANDER`), `src/lib/storage/media-policy.ts` (+`blog-ai-image` purpose, scope author/self) & `media-service.ts` (upload/read gate for it); Create `src/lib/ai/images.ts`; Test `__tests__/blog-ai-lib.test.ts`.
**Produces:** `writeBlogArticle({topic,articleType,wordCountTarget})`; `generateBlogImage(prompt)` + `isImageGenConfigured()`; `MediaPurpose` `blog-ai-image`; `ai_content` feature.
- [ ] Step 1 (RED): unit tests (mock `@/lib/ai/together` togetherClient + hasTogetherKey) — writeBlogArticle returns {title,content} from a mocked completion and returns a safe empty/typed result when no key; generateBlogImage returns bytes+contentType from a mocked images.generate and null when no key; plans matrix has `ai_content: 'STANDER'`; media-policy registers `blog-ai-image`.
- [ ] Step 2: Implement. `writeBlogArticle` (Together text model via `togetherModelFor`, safety charter, clamp wordCountTarget 150-2000, articleType from a fixed set, parse to {title, content} matching BlogHub's create shape). `images.ts` `generateBlogImage` via `togetherClient().images.generate({ model: process.env.BLOG_AI_IMAGE_MODEL ?? '<documented FLUX default>', prompt, ... })`, returns bytes+contentType (decode b64/url per the SDK response), null when `!hasTogetherKey()`. `media-policy.ts`: add `blog-ai-image` (image types, env ceiling, a `self`/author scope — scopeId = the author's own userId so assertCanUploadTo allows the owner); `media-service.ts`: upload gate (owner-only) + read gate (any signed-in, or author — choose; blog images end up in published posts so a published-post image should be readable; simplest: readable by any signed-in viewer, and the public blog image is served via the post. Keep consistent with course-image readability). `plans.ts`: add `'ai_content'` to the Feature union + `ai_content: 'STANDER'`; update the plans matrix test.
- [ ] Step 3: Run `npx jest blog-ai-lib plans` + `tsc`. Commit `feat(blog-ai): writer + image libs, blog-ai-image media, ai_content gate`.

---

## Task 2: AI routes (write + image) with paid gate + quota
**Files:** Create `src/app/api/blog/ai/write/route.ts`, `src/app/api/blog/ai/image/route.ts`; a small quota helper (reuse rate-limit or a ledger); Test `__tests__/blog-ai-routes.integration.test.ts`.
**Consumes:** T1. **Produces:** `POST /api/blog/ai/write` -> `{title,content}`; `POST /api/blog/ai/image` -> `{mediaId}`.
- [ ] Step 1 (RED): integration tests (Together mocked; a STANDER user via a subscription row; a FREE user) — /write: FREE -> upgrade/denied, signed-out 401, STANDER -> {title,content}; no key -> 503; over `BLOG_AI_DAILY_WRITES` -> 429. /image: STANDER -> uploads to object store + returns a mediaId owned by the author; FREE -> denied; no key -> 503; over `BLOG_AI_DAILY_IMAGES` -> 429.
- [ ] Step 2: Implement both routes: session (401) -> `requireFeature('ai_content')` -> zod validate -> quota check (env-based daily count per user) -> call the lib -> (image) upload bytes to the object store (purpose `blog-ai-image`, scopeId = author id) via the media service + mark READY, return mediaId. Map no-key to 503.
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(blog-ai): paid, quota-limited write + image routes`.

---

## Task 3: UI — replace ai-editor.tsx with the AI assist panel
**Files:** Rewrite `src/components/blog/ai-editor.tsx` (the mis-filled staff-salary file) into the AI assist panel; wire into `src/components/blog/BlogHub.tsx` write view; Test `__tests__/blog-ai-ui.test.tsx`.
- [ ] Step 1 (RED): component tests (mock fetch) — the panel renders topic + article-type select + word-count input + Generate; Generate POSTs /api/blog/ai/write and fills the title+content editor fields from the response; "Generate image" POSTs /image and inserts the image (by mediaId) into the content; a FREE user sees the FeatureLock upgrade state (gate via the plan prop/FeatureLock as PrayerCircles/Groups do); a 503/429 shows an inline error.
- [ ] Step 2: Implement the panel (replace ALL the old staff-salary code) and mount it in BlogHub's write/create view; paid-gate the UI with FeatureLock (`ai_content`/plan prop); insert generated content + image into the existing editor state.
- [ ] Step 3: Run `npx jest blog-ai-ui` + `tsc`. Commit `feat(blog-ai): AI assist panel (writer + image) in the blog editor`.

---

## Final verification
- [ ] `npx jest blog-ai blog plans --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` green; `tsc --noEmit` clean.
- [ ] Document `BLOG_AI_IMAGE_MODEL` (FLUX), `BLOG_AI_DAILY_WRITES`, `BLOG_AI_DAILY_IMAGES` defaults in the spec.
- [ ] Do NOT push; controller merges to main.

## Spec coverage
writer (T1/T2/T3), image via Together FLUX -> object store (T1/T2/T3), paid STANDER gate + quota (T1/T2), replace mis-filled ai-editor.tsx (T3), graceful 503 no-key (T1/T2/T3). No new provider.
