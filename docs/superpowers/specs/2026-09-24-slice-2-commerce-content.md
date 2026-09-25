# Slice 2 - Commerce & Content (Shop, Blog, Events, Programs)

Status: PLANNED. Execute AFTER Slice 1 (Foundation: plan-gating + sidebar) is merged.
Author: planning session 2026-09-24. Branch base: scripture-integrity.

## Goal
Turn the four empty "Explore" dashboard stubs into working features, reachable inside
every role dashboard (client, ambassador, staff) without logging out:

- Shop: browse, order, pay; smart AI product recommendations.
- Blog: read the public blog; author two kinds of post (community-only vs public main-site), admin-approved.
- Events: browse, book, pay; user-submitted events promoted to a public directory (inquiry -> admin approve/edit -> choose fee -> pay -> publish).
- Programs: same promote-to-directory flow as events.

Non-goals for this slice: Friends, Community groups/calls, prayer circles, Support live-chat/AI agent,
Start Your Restoration. Those are later slices.

## Depends on (from Slice 1 Foundation)
- `src/lib/plans.ts` - `getUserPlan(userId)`, `canAccess(plan, feature)`, `Feature` union.
- `<FeatureLock>` component (locked panel + Upgrade CTA).
- Restructured sidebars already contain Shop/Blog/Events/Programs under "Explore".
Gating for this slice (per approved matrix): Shop, Blog read/author, Events/Programs browse+book
are available to ALL plans. Promotion is pay-per-listing (any plan). So this slice adds almost no
hard plan-locks; it mainly wires commerce + authoring + the promotion/approval flow.

## Reuse surface (already in the codebase - do NOT rebuild)
- Products: `model Product` (schema.prisma:201), statuses DRAFT/PENDING_APPROVAL/PUBLISHED/ARCHIVED/OUT_OF_STOCK.
  `GET /api/products` + `/api/products/[id]`. Main pages: `src/app/(main)/shop/{page,[slug],cart,confirmation}`.
- Orders: `model Order` / `model OrderItem` (schema.prisma:247,531). Shown already in dashboard Settings.
- Shop checkout: `POST /api/checkout` `{type:'shop', items, orderId, email}` -> `createShopCheckout` (Stripe) in `src/lib/stripe.ts`.
- Blog: `model BlogPost` (schema.prisma:298), statuses DRAFT/PENDING_APPROVAL/PUBLISHED/SCHEDULED/ARCHIVED.
  `GET/POST /api/blog` (POST already forces PENDING_APPROVAL for non-admins), `/api/blog/[slug]`.
  Public byline uses `author.displayName` (see [[phi-plaintext-drop-cutover]]). Main pages `src/app/(main)/blog/{page,[slug]}`.
- Events: `model Event` (schema.prisma:429, status enum EventStatus incl. DRAFT), `model EventRegistration` (636, keyed by email).
  `/api/events` + `/api/events/[slug]`. Main pages `src/app/(main)/events/{page,[slug]}`.
- Programs: `model Program` (schema.prisma:353) - NOTE: currently NGO-internal (budget, beneficiaries), NOT user-authored. See Open Question O1.
- Promotion/boost: `POST /api/boost/payment` `{entityId, entityType: BLOG_POST|EVENT|PRODUCT|PROGRAM, paymentMethod: WALLET|CARD}`,
  `model BoostPricing`, `boostedUntil` on each entity, admin at `src/app/admin/boost-pricing`. NOTE: the CARD path is
  a SIMULATION today (boost/payment/route.ts:54) - real money must go through Stripe (see Task E4 / Open Question O2).
- AI: all model calls go through `src/lib/ai/` (Together/Llama). New AI (recommendations) MUST route through a single
  new module `src/lib/ai/agents.ts` (added in Foundation, or add here) so the future self-hosted MyVow Llama swaps in with no rewrite.

## Data-model changes (migrations - follow [[prisma-migrate-workflow]]: migrate diff --from-migrations + deploy; strip the pgvector DROP INDEX; classify residency)
1. `BlogPost.audience` enum `PostAudience { COMMUNITY, PUBLIC }` default `PUBLIC`. COMMUNITY posts render only inside
   the dashboard community/blog views and are excluded from `GET /api/blog` (which serves the public site). Residency: REGIONAL (user content).
2. User-submitted events: reuse `Event` with a new `submittedByUserId String?` (relation to User) + rely on existing
   `status` (DRAFT -> PENDING_APPROVAL via new value, or use a separate `EventListingRequest` model - see O1). Residency: REGIONAL.
3. `PromotionRequest` model (the inquiry/approval spine for promote-my-event/program):
   `{ id, userId, entityType (EVENT|PROGRAM|PRODUCT|BLOG_POST), entityId, details Json, status (PENDING|APPROVED|CHANGES_REQUESTED|REJECTED|PAID|LIVE), adminNote String?, feeTier String?, createdAt, updatedAt }`.
   Residency: REGIONAL. This is what powers: click Promote -> fill inquiry -> admin approve/request-edit -> choose fee -> pay -> publish/boost.
4. If AI recommendations need persisted signals beyond existing journals/community/chat, add none for MVP - derive at request time.

## Tasks

### A. Shop (dashboard)
- A1. Replace `src/app/client/dashboard/shop/page.tsx` stub with a real browse grid: fetch PUBLISHED products
  (reuse `/api/products` or a direct prisma read in the server component), category filter, search, product cards.
  Mirror to `src/app/ambassador/dashboard/shop/page.tsx` and `src/app/staff/dashboard/shop/page.tsx` (shared component
  `src/components/shop/ShopBrowser.tsx`).
- A2. Product detail + add-to-cart inside the dashboard (reuse main `(main)/shop/[slug]` logic; extract a shared cart lib
  if the cart is currently page-local). Cart persists per user (localStorage is fine for MVP; a `Cart` model is optional - O3).
- A3. Checkout: reuse `POST /api/checkout` `{type:'shop'}`; on success land on an in-dashboard confirmation. Orders already
  surface in Settings > Orders.
- A4. Smart recommendations: new `src/components/shop/RecommendedForYou.tsx` fed by `getProductRecommendations(userId)` in
  `src/lib/ai/agents.ts`. MVP signal set: recent JournalEntry text, the user's community posts, ChatRestore topic/pathway,
  and followed friends' purchases (friends not built yet -> guard behind a null-safe check). The agent returns product ids
  ranked; render top N that are PUBLISHED and in stock. Must degrade gracefully to "featured/newest" when the model or
  signals are absent (same pattern as covenant-plan.ts hasTogetherKey fallback).
- Acceptance: a client can browse, add to cart, pay with Stripe test card, see the order in Settings; recommendations
  render and never crash when signals/model are missing.

### B. Blog (dashboard)
- B1. Reader: `src/app/*/dashboard/blog/page.tsx` lists PUBLISHED public posts (reuse `/api/blog`) + reads `[slug]`.
- B2. Authoring UI: `src/components/blog/PostComposer.tsx` (title, excerpt, content, categories, tags, featured image,
  audience selector COMMUNITY|PUBLIC). Submits to `POST /api/blog` (extended to accept `audience`).
- B3. Extend `POST /api/blog`: accept `audience`; COMMUNITY posts skip admin approval (they are in-community only) and are
  excluded from the public `GET /api/blog`; PUBLIC posts keep the existing non-admin -> PENDING_APPROVAL behavior.
- B4. "My posts" view in the dashboard (status chips: draft/pending/published) - can reuse the Settings submissions table pattern.
- Acceptance: a user can write a COMMUNITY post (visible in-community, never on the public site) and submit a PUBLIC post
  that appears on the main site only after admin approval.

### C. Events (dashboard: browse + book)
- C1. Browse: `src/app/*/dashboard/events/page.tsx` lists upcoming PUBLISHED events (reuse `/api/events`), boosted ones first.
- C2. Book + pay: register via EventRegistration; paid events go through Stripe (extend `/api/checkout` with `type:'event'`
  or add `/api/events/[slug]/register`). Registration keyed by the user's sealed identity.email (see AccountSettings pattern).
- Acceptance: a user books a free event (instant) and pays for a paid event (Stripe), and it shows in Settings > Events.

### D. Events & Programs (promote-to-directory flow)
- D1. "Promote my event" entry (button on the events page) -> inquiry form collecting the detailed event info. Enforce the
  content policy up front (marriage / Christian / business events only; copy shown, and the AI moderation agent -
  `src/lib/ai/agents.ts moderatePromotionRequest()` - flags off-policy submissions for the admin).
- D2. Create a `PromotionRequest` (status PENDING) + a DRAFT Event owned by `submittedByUserId`.
- D3. Admin review UI under `src/app/admin/...` (reuse the content-approval pattern at `src/app/admin/content-approval`):
  approve / request-changes (with note) / reject.
- D4. On APPROVE -> user chooses a fee tier -> pays -> event is PUBLISHED to the directory and boosted. Prefer Stripe for the
  fee (see O2); the existing boost `boostedUntil` marks directory prominence.
- D5. Programs: same flow reusing `PromotionRequest` with entityType PROGRAM - BUT resolve O1 first (Program is NGO-internal today).
- Acceptance: click Promote -> submit inquiry -> admin approves -> pay -> event appears in the public directory; off-policy
  submissions are flagged.

### E. Cross-cutting
- E1. Shared components live in `src/components/{shop,blog,events}` and are imported by all three role dashboards so
  client/ambassador/staff stay identical (same approach as PortalShell / AccountSettings, see [[account-consolidated-into-dashboards]]).
- E2. All new server reads of user identity go through `getIdentity` (never User PII directly) - see [[phi-plaintext-drop-cutover]].
- E3. Every AI call goes through `src/lib/ai/agents.ts`; no direct provider calls in feature code.
- E4. Any real-money path uses Stripe (`src/lib/stripe.ts`); do NOT ship the simulated CARD branch of boost/payment for
  user-facing fees.
- E5. Tests: node-env integration suites per [[myvow-test-db-parallel-race]] (repoint-then-require, `export {}`), covering
  audience filtering (COMMUNITY excluded from public blog), promotion state machine, and recommendation fallback.

## Open questions for the cloud agent to confirm before building
- O1. Programs: `model Program` is NGO-internal (budget/beneficiaries). Does "promote a program like an event" mean users
  create a NEW user-facing program-listing (new model `ProgramListing`, recommended), or reuse `Event` with a category?
  Do NOT overload the NGO Program model with user submissions without a decision.
- O2. Promotion/listing fees + event ticket payments: confirm Stripe for all real money (recommended) vs. the existing
  Wallet/boost path. The boost CARD path is currently a simulation and must not handle real fees as-is.
- O3. Cart persistence: localStorage MVP vs. a `Cart` model. Recommend localStorage now; add a model only if cross-device carts are required.
- O4. Recommendation signals: confirm it is acceptable to read JournalEntry/community/chat topic signals for the
  recommender (privacy posture) - these are the user's own content (self-read), but confirm the product intent.

## Sequencing within Slice 2
A (Shop) and B (Blog) are independent and can be parallelized. C (Events browse/book) before D (promotion). E is continuous.
Recommend order: B -> A -> C -> D, since B reuses the most existing code and validates the shared-component pattern cheaply.
