# Slice 17 — Blog AI writer + AI image generator (paid)

**Date:** 2026-10-07
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 17) + global rules (ALL AI through `src/lib/ai/*`,
graceful without `TOGETHER_API_KEY`, plans.ts gating, media-by-id object store, tests).

## Goal
Inside the (free) blog, a **paid** AI assistant: generate an article (choose word count + article type) and
generate images to insert into it. Also delete/replace the mis-filled `src/components/blog/ai-editor.tsx`
(it currently holds unrelated staff-salary table code — a copy-paste leftover).

## Owner decisions
- Paid gate = **STANDER+** via a new `ai_content` feature key (blog itself stays FREE).
- Images via **Together FLUX** (reuses `TOGETHER_API_KEY`), stored in the object store (media-by-id), inserted
  into the article. Graceful 503 when no key / unavailable. No new paid provider.

## What ships

### 1. AI writer (text)
`writeBlogArticle({ topic, articleType, wordCountTarget }): Promise<{ title; content }>` in `src/lib/ai/agents.ts`
(the only place model calls live). Uses the Together text model (`togetherClient()`), a safety charter
consistent with the other agents (no medical/clinical claims; grounded, on-topic). `articleType` is a fixed set
(e.g. Devotional, How-to, Testimony-style, Encouragement, Announcement). `wordCountTarget` is clamped to a sane
band (e.g. 150-2000). Output is parsed/validated into our blog content shape (markdown or the block format the
editor already uses — match BlogHub's existing create payload). Degrades: no key -> the route answers 503
("AI is not available"), never a placeholder.

### 2. AI image (Together FLUX)
`src/lib/ai/images.ts` -> `generateBlogImage(prompt): Promise<{ bytes: Buffer; contentType: string } | null>`
via `togetherClient().images.generate({ model: <FLUX model from env or a documented default>, prompt, ... })`
(the OpenAI-compatible images API). `isImageGenConfigured()` = `hasTogetherKey()`. The ROUTE uploads the returned
bytes to the object store under a new media purpose `blog-ai-image` (scoped to the author) and returns the
`mediaId`; the client inserts `/api/media/objects/[id]` into the article. No external image URL is ever stored.
Graceful: no key -> 503.

### 3. Paid gate + quota
`plans.ts`: add feature `ai_content: 'STANDER'`. Both AI routes call `requireFeature(userId, 'ai_content')`
(FREE -> the standard upgrade response). A modest per-user daily quota (from env, e.g.
`BLOG_AI_DAILY_WRITES` default 20, `BLOG_AI_DAILY_IMAGES` default 20) bounds cost (count via a lightweight
ledger or the existing rate-limit helper). Over quota -> 429 with a clear message.

### 4. API
- `POST /api/blog/ai/write { topic, articleType, wordCountTarget }` (paid) -> `{ title, content }`.
- `POST /api/blog/ai/image { prompt }` (paid) -> `{ mediaId }` (after object-store upload).
Both: session (401), `requireFeature('ai_content')`, zod validation, quota, graceful 503 when no key.

### 5. UI (replace the mis-filled ai-editor.tsx)
Delete the staff-salary content in `src/components/blog/ai-editor.tsx` and make it a real **AI assist panel**
used by `BlogHub` write view: inputs for topic, article type (select), word count (number/slider); a Generate
button that POSTs /write and fills the title+content editor fields; a "Generate image" control (prompt) that
POSTs /image and inserts the returned image into the content. Paid-gated UI via the existing FeatureLock (FREE
users see the upgrade prompt). Errors (503/429) shown inline.

## No hard-coding / privacy
No model ids / limits hard-coded in feature code: the FLUX model id and quotas come from env with documented
defaults; the Together key from env, read lazily. Generated images go to the object store (author-scoped),
never an external URL. AI output is a DRAFT the author edits before publishing (existing blog moderation/approval
unchanged). Plain ASCII.

## Tests
- Unit: `writeBlogArticle` (mock Together -> parses to {title,content}; no key -> safe/empty + the route maps to
  503); `generateBlogImage` (mock -> bytes; no key -> null); plan matrix `ai_content: STANDER`.
- Integration (real Postgres where needed; Together mocked): /write and /image paid-gated (FREE -> upgrade, 401
  signed-out), quota enforced (over -> 429), 503 when no key; /image uploads to the object store and returns a
  mediaId owned by the author.
- Component: the AI assist panel renders for a paid user, Generate POSTs the inputs and fills the editor, image
  insert works; FREE user sees the lock.

## Not in scope
SEO scoring changes, the public blog rendering, or the group-tagging from 15c-2 (unchanged). No new AI provider.
