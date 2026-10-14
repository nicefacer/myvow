# Coach "My Services" — storefront products (design)

Date: 2026-09-28
Status: Approved for implementation
Scope: One slice. First of a four-part coach-dashboard request (My Services →
My Forum → My Trainings; the `/chatrestore#pricing` 404 is already fixed).

## Goal

Turn the read-only coach "Pricing" page into a real storefront authoring
surface. A coach creates rich **products** through an 8-step wizard (per
`product page.md`), each product gets its own public page, and products surface
as a section on the existing `/meet-your-coach/[handle]` store page. Nothing
hardcoded that carries liability (prices, fees, verification are read from real
sources), production-ready, unit + integration tested.

## Decisions taken (owner-approved)

1. **New `CoachProduct` family**, `CoachService` left untouched. `CoachService`
   is already wired into escrow / `PackagePurchase` / `ServiceScopeAgreement`;
   overloading it would risk live payment plumbing. Products are the
   first-class storefront entity; packages carry their own `priceCents` and
   "Book" hands `productId`+`packageId` to the existing checkout.
2. **Public product URL** is nested under the existing store route:
   `/meet-your-coach/[handle]/[productSlug]`, AND products also render as a
   "Products & Services" **section on the existing** `/meet-your-coach/[handle]`
   page. Additive only — no existing section is removed or restructured.
3. Full 8-step wizard from `product page.md`.

## Non-negotiables (owner: "no hardcoding that will cause liability")

- Money is **integer minor units** everywhere, matching `CoachService.priceCents`.
- Any fee / earnings figure reads from the canonical escrow source:
  `DEFAULT_PLATFORM_FEE_BPS` (`src/lib/escrow/money.ts`, 1700 = 17%) with the
  per-coach override via `feeBps` (`src/lib/escrow/ledger.ts`) and the
  processor fee (`src/lib/escrow/processor-fee.ts`). No literal 17% / 0.17.
- Verification/trust badges read real `CoachProfile` / `Counselor` state, never
  a hardcoded "Verified".
- No mock/sample product data leaks into a coach's real store (the existing
  `SAMPLE_COACHES` fallback stays only for empty-directory bootstrap).

## Data model

New models, all children of `CoachProfile`. Prisma migration via
`migrate diff --from-migrations` + `deploy`, pgvector `DROP INDEX` stripped,
every new model classified for residency (marketplace/business content, not
PHI).

### `CoachProduct`
- `id`, `profileId` → `CoachProfile` (cascade), `slug`
- unique `[profileId, slug]`
- `productType` enum `CoachProductType`: `ONE_ON_ONE | GROUP | COURSE | WEBINAR |
  WORKBOOK | SUBSCRIPTION | PACKAGE | CUSTOM`
- `title`, `tagline?`, `category?`, `subcategory?`, `language?`
- `deliveryMethods String[]` (`ZOOM | GOOGLE_MEET | PHONE | WHATSAPP | TELEGRAM |
  IN_PERSON | RECORDED | DOWNLOAD` — stored as strings, validated by enum)
- `description String @db.Text` (rich text / markdown)
- `heroMediaId?` → `CoachProductMedia.id` (which product image is the hero)
- `visibility` enum `CoachProductVisibility`: `DRAFT | PUBLISHED | PRIVATE`
  (default `DRAFT`)
- SEO: `metaTitle?`, `metaDescription?`
- Availability: `bookingRequired Boolean @default(false)`, `timezone?`,
  `workingDays String[]`, `hoursStart?` (e.g. "09:00"), `hoursEnd?`
- Denormalized `ratingAverage Float @default(0)`, `ratingCount Int @default(0)`
- `sortOrder Int @default(0)`, `createdAt`, `updatedAt`
- `@@index([profileId, visibility])`

### `CoachProductPackage`
- `id`, `productId` (cascade), `tier` enum `CoachPackageTier` `BASIC | STANDARD |
  PREMIUM`, unique `[productId, tier]`
- `name`, `description?`
- `priceCents Int`, `currency String @default("USD")`
- `sessionLengthMinutes?`, `sessionCount?`, `deliveryDays?`, `emailSupport Boolean @default(false)`
- `resources String[]`
- Discount: `originalPriceCents?`, `discountPercent?`, `discountEndsAt?`, `couponCode?`
- `sortOrder Int`

### `CoachProductBenefit`
- `id`, `productId` (cascade), `text`, `sortOrder`

### `CoachProductExtra`
- `id`, `productId` (cascade), `title`, `priceCents Int`, `currency`, `sortOrder`

### `CoachProductFaq`
- `id`, `productId` (cascade), `question`, `answer`, `sortOrder`

### `CoachProductMedia`
- `id`, `productId` (cascade), `mediaObjectId` → `MediaObject` (`@db.Uuid`, the
  upload-pipeline model with `purpose`/`scopeId`/`status`; NOT the legacy
  `Media` model), `caption?`, `sortOrder`
- `kind` (`IMAGE | VIDEO | PDF | AUDIO`) is derived from
  `MediaObject.contentType` at read time; hero is `CoachProduct.heroMediaId`

### `CoachProductReview`
- `id`, `productId` (cascade), `userId` → `User`
- `overall Int`, `communication Int`, `knowledge Int`, `helpfulness Int` (1–5)
- `wouldRecommend Boolean`
- `comment String @db.Text`
- `moderationStatus String @default("APPROVED")` — visible on publish; a
  future moderation UI can flip to `REJECTED`/`PENDING`. (No product-review
  moderation surface this slice, so `PENDING` would mean reviews never show.)
  Public loader/aggregate exclude `REJECTED`.
- `createdAt`, `updatedAt`, unique `[productId, userId]`
- `@@index([productId, moderationStatus, createdAt])`

Availability is fields on `CoachProduct`, not a table (the spec's Availability
is 1:1 — a child table buys nothing).

## Library / repository layer

`src/lib/coach-products/` :
- `products.ts` — CRUD + publish, slug generation (`slugify` + uniqueness per
  profile), draft-first create, ownership resolution (email → user →
  CoachProfile).
- `pricing.ts` — pure functions: effective price (original vs sale), discount
  validity by date, "From $X" (min package price), package tier ordering.
- `reviews.ts` — one-per-user enforcement, transactional aggregate recompute of
  `ratingAverage`/`ratingCount`.
- `public.ts` — `getPublishedProductsForProfile(profileId)`,
  `getPublishedProductByHandleSlug(handle, slug)`; returns only `PUBLISHED`;
  never touches sample data.
- `enums.ts` — the string-validated enums for delivery methods etc.

Pure functions unit-tested in isolation; DB functions integration-tested.

## APIs (`/api/coach/products`)

Follow the existing `handle` / `requireActor` / `limitWrites` / `parseBody`
pattern from `src/lib/course-builder/http.ts`. Every route resolves the caller's
CoachProfile and rejects operations on products they don't own (404, not 403,
to avoid confirming existence).

- `GET /api/coach/products` — list caller's products.
- `POST /api/coach/products` — create draft (title + type).
- `GET|PATCH|DELETE /api/coach/products/[productId]`
- `PUT /api/coach/products/[productId]/packages` — replace package set (1–3).
- `PUT /api/coach/products/[productId]/benefits` — replace ordered array.
- `PUT /api/coach/products/[productId]/extras`
- `PUT /api/coach/products/[productId]/faqs`
- `POST /api/coach/products/[productId]/media` — attach a completed upload.
- `DELETE /api/coach/products/[productId]/media/[mediaId]`
- `POST /api/coach/products/[productId]/publish` — validates required fields
  (title, ≥1 package with price, description) before flipping to `PUBLISHED`.
- `POST /api/coach/products/[productId]/reviews` — auth member, one per user,
  recompute aggregate. (Public read via the page loader.)

Media purposes `coach-product-image | coach-product-video | coach-product-file`
added to `src/lib/storage/media-policy.ts` (a `MediaPurpose` union member each,
with type/size rules), `scopeId = productId`, reusing the presigned-PUT flow
(`/api/media/uploads` → `.../complete`). `POST .../media` records a
`CoachProductMedia` row pointing at the completed `MediaObject`; the public page
resolves bytes through `signedReadUrl` / the `/api/media/objects` redirect.

## AI assist (spec §AI-assisted creation)

Reuses the existing coach AI-jobs infra (`/api/coach/ai-jobs`, same async job
pattern as course generation). A "Draft with AI" action drafts description,
benefits, three packages, FAQs, extras, and SEO from title + type + category.
Output lands in the wizard as editable fields; nothing is auto-published.
Deferred if AI-jobs infra doesn't cleanly extend — flagged, not silently
skipped.

## Coach dashboard UI

- Nav label `Pricing` → `My Services` in
  `src/app/coach/provider-dashboard/layout.tsx`. **Route path stays `/pricing`**
  (no broken inbound links; lower risk). Page heading + `metadata.title` → "My
  Services".
- Page = product list (draft / published / private badges; edit / preview /
  delete) + "New product" → 8-step wizard. Existing `DiscountCodeList` section
  retained.
- Wizard = client component, one step per screen, autosaves a draft after step 1
  (Type + Title) so nothing is lost:
  1. Product type
  2. Basic info (title, tagline, category, subcategory, language, delivery)
  3. Description (rich editor)
  4. Benefits ("what customers get" — unlimited array)
  5. Pricing (1–3 packages + discount)
  6. Media (images / video / PDF / audio via the upload pipeline; hero pick)
  7. Availability (booking required, timezone, working days, hours)
  8. SEO & publish (slug, meta, visibility)

## Public storefront

- `/meet-your-coach/[handle]` gains a **"Products & Services"** section
  (additive). Cards: hero image, title, tagline, "From $X", rating, type badge.
  Empty state when the coach has no published products.
- `/meet-your-coach/[handle]/[productSlug]` — Fiverr-style page: hero, title,
  rating, verified-coach trust row (real profile/counselor state), price card,
  About, What You'll Get, Packages table, Gallery, Reviews (dimension
  breakdown), FAQ, sticky sidebar (Book / Message). `Book` → existing
  `/coach/checkout?productId=…&packageId=…`. `notFound()` for unpublished /
  unknown slug.
- `getCoachByHandle` gets a sibling loader for products; the `SAMPLE_COACHES`
  empty-state fallback is preserved and never mixed with real product data.

## Testing

Unit (`__tests__`, jsdom/node as appropriate):
- pricing: effective price, discount validity by date, "From $X", tier ordering.
- slug generation + per-profile uniqueness collisions.
- package validation (1–3, tier uniqueness, price ≥ 0).
- review aggregate recompute; availability field validation; moderation default.

Integration (node env, serial, repoint-then-require, `export {}` — per test-DB
memory):
- product CRUD authz: coach A cannot read/edit/delete coach B's product (404).
- publish gating (missing package/description rejected).
- media purpose scoping to productId.
- review one-per-user + aggregate recompute.
- public loader returns only `PUBLISHED`, excludes `DRAFT`/`PRIVATE`.

Whole suite green before the slice is called done.

## Build staging (single slice, separate commits on `main`)

1. Schema + migration + residency + `coach-products` lib + unit tests.
2. APIs + media purposes + integration tests.
3. Wizard UI + AI assist.
4. Public store section + product page + reviews.

## Out of scope (flagged, not dropped)

- Real package → escrow purchase wiring. Checkout stays as it is today (mock
  gateways); `Book` passes the ids so the wiring is a later, isolated change.
- Purchaser-verified review gating. Defaults to "authenticated member" now,
  so reviews are real and testable; verified-purchase gating follows once
  checkout is real.
- Calendar/scheduling integration. Availability is stored and displayed, not
  wired to a live booking calendar.
