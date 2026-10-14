# Coach "My Services" Storefront — Implementation Plan

> **For agentic workers:** Execute task-by-task. Steps use `- [ ]` for tracking.
> TDD, DRY, YAGNI, frequent commits on `main` (owner workflow: no PRs).

**Goal:** Give coaches an 8-step wizard to author rich storefront products, each
with its own public page, surfaced as a section on `/meet-your-coach/[handle]`.

**Architecture:** New `CoachProduct` family under `CoachProfile`; `CoachService`
+ escrow left untouched. Pure pricing/slug/review logic in `src/lib/coach-products/`,
REST under `/api/coach/products`, wizard client component, public pages on the
coach subdomain.

**Tech Stack:** Next.js App Router, Prisma/Postgres, Zod, existing media pipeline
(`MediaObject`), coach AI-jobs infra, Jest.

## Global Constraints (verbatim from spec)

- Money = integer minor units (`priceCents`), matching `CoachService.priceCents`.
- Fees/earnings read from `DEFAULT_PLATFORM_FEE_BPS` (`src/lib/escrow/money.ts`),
  per-coach `feeBps` (`src/lib/escrow/ledger.ts`), processor fee
  (`src/lib/escrow/processor-fee.ts`). No literal 17% / 0.17.
- Verification/trust badges read real `CoachProfile`/`Counselor` state.
- No sample/mock product data in a coach's real store.
- Prisma migration via `migrate diff --from-migrations` + `deploy`; strip the
  pgvector `DROP INDEX`; classify new models for residency.
- Integration tests: node env, serial, repoint-then-require, `export {}`.
- Media model is `MediaObject` (`@db.Uuid`), not legacy `Media`.

---

## File Structure

- `prisma/schema.prisma` — new models + enums.
- `prisma/migrations/<ts>_coach_products/migration.sql` — generated, cleaned.
- `src/lib/residency/classification.ts` — classify new tables (modify).
- `src/lib/coach-products/enums.ts` — delivery methods, product types, tiers.
- `src/lib/coach-products/pricing.ts` — pure price/discount math.
- `src/lib/coach-products/slug.ts` — slug generation + uniqueness.
- `src/lib/coach-products/products.ts` — CRUD + publish + ownership.
- `src/lib/coach-products/reviews.ts` — review write + aggregate recompute.
- `src/lib/coach-products/public.ts` — published-only public loaders.
- `src/lib/storage/media-policy.ts` — add 3 purposes (modify).
- `src/app/api/coach/products/**` — REST routes.
- `src/app/coach/provider-dashboard/pricing/page.tsx` — product list (modify).
- `src/app/coach/provider-dashboard/layout.tsx` — nav label (modify).
- `src/components/coach/product-wizard/**` — 8-step wizard.
- `src/app/coach/(main)/meet-your-coach/[handle]/page.tsx` — add products section (modify).
- `src/app/coach/(main)/meet-your-coach/[handle]/[productSlug]/page.tsx` — product page (create).
- `src/components/coach/ProductReviews.tsx`, `ProductReviewForm.tsx`.
- `__tests__/coach-products/*.test.ts` — unit + integration.

---

## STAGE 1 — Schema + lib + unit tests

### Task 1: Schema + enums + migration

**Files:** Modify `prisma/schema.prisma`, `src/lib/residency/classification.ts`;
create migration.

- [ ] Add enums `CoachProductType`, `CoachProductVisibility`, `CoachPackageTier`,
  `CoachProductMediaKind`, and models `CoachProduct`, `CoachProductPackage`,
  `CoachProductBenefit`, `CoachProductExtra`, `CoachProductFaq`,
  `CoachProductMedia`, `CoachProductReview` per spec. Add reverse relations:
  `CoachProfile.products`, `User.coachProductReviews`, `MediaObject.productMedia`.
- [ ] Classify all 7 new tables in residency classification (marketplace
  business content; not PHI).
- [ ] Generate migration: `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script > migration.sql`, strip pgvector `DROP INDEX`, place under a new timestamped dir, `npx prisma migrate deploy`, `npx prisma generate`.
- [ ] Verify: `npx prisma validate` clean; `npx tsc --noEmit` unaffected.
- [ ] Commit: `feat(coach-products): schema + migration`.

### Task 2: `enums.ts` + `pricing.ts` (pure) with unit tests

**Files:** Create `src/lib/coach-products/enums.ts`, `pricing.ts`,
`__tests__/coach-products/pricing.test.ts`.

**Produces:**
- `DELIVERY_METHODS`, `isDeliveryMethod(v): boolean`.
- `effectivePriceCents(pkg): number` — sale price if a valid discount, else price.
- `discountActive(pkg, now: Date): boolean` — has discountPercent && (!ends || ends>now).
- `fromPriceCents(packages): number | null` — min effective price, null if none.
- `orderPackages(packages)` — BASIC, STANDARD, PREMIUM order.

- [ ] Write failing tests: discount active/expired by date; effective price with
  and without discount; fromPrice picks min; empty → null; tier ordering.
- [ ] Run, verify fail. Implement pure functions. Run, verify pass.
- [ ] Commit: `feat(coach-products): pricing + enums`.

### Task 3: `slug.ts` with unit tests

**Files:** Create `src/lib/coach-products/slug.ts`,
`__tests__/coach-products/slug.test.ts`.

**Produces:** `slugify(title): string`; `uniqueSlug(base, existing: string[]): string`
(appends `-2`, `-3`… on collision).

- [ ] Failing tests: slugify lowercases/strips punctuation/spaces→dashes,
  non-ASCII handled; uniqueSlug collision suffixing.
- [ ] Implement, pass, commit: `feat(coach-products): slug`.

---

## STAGE 2 — Data functions + APIs + integration tests

### Task 4: `products.ts` (DB CRUD + ownership + publish validation)

**Files:** Create `src/lib/coach-products/products.ts`,
`__tests__/coach-products/products.int.test.ts` (node env, serial).

**Consumes:** slug, pricing helpers. **Produces:**
- `resolveOwnerProfile(userId): Promise<CoachProfile | null>`.
- `createProduct(profileId, {type, title}): Promise<CoachProduct>` (draft, slug).
- `getOwnedProduct(profileId, productId)` → null if not owner.
- `updateProduct`, `deleteProduct`, `replacePackages/Benefits/Extras/Faqs`.
- `publishProduct(profileId, productId)` — throws `ProductValidationError` if no
  title / no package with price / no description; else visibility=PUBLISHED.

- [ ] Integration tests: create draft; owner isolation (coach B `getOwnedProduct`
  → null); publish gating (missing package rejected, complete product published);
  replacePackages enforces 1–3 + tier uniqueness.
- [ ] Implement. Run serial suite green. Commit: `feat(coach-products): repository`.

### Task 5: `reviews.ts` + aggregate

**Files:** Create `src/lib/coach-products/reviews.ts`,
`__tests__/coach-products/reviews.int.test.ts`.

**Produces:** `submitReview(productId, userId, dims): Promise<Review>` (upsert
one-per-user in a txn, recompute `ratingAverage`/`ratingCount` over APPROVED+own);
`recomputeProductRating(tx, productId)`.

- [ ] Tests: first review sets avg/count; second by same user updates (still 1);
  two users average correctly.
- [ ] Implement, pass, commit: `feat(coach-products): reviews`.

### Task 6: `public.ts` loaders

**Files:** Create `src/lib/coach-products/public.ts`,
`__tests__/coach-products/public.int.test.ts`.

**Produces:** `getPublishedProductsForProfileId(id)`,
`getPublishedProductByHandleSlug(handle, slug)` (PUBLISHED only, includes
packages/benefits/media/faqs/reviews), returns null otherwise.

- [ ] Tests: DRAFT/PRIVATE excluded; PUBLISHED returned with children; unknown
  slug → null.
- [ ] Implement, pass, commit.

### Task 7: media purposes

**Files:** Modify `src/lib/storage/media-policy.ts`;
`__tests__/coach-products/media-policy.test.ts`.

- [ ] Add `coach-product-image|video|file` to `MediaPurpose` union +
  `MEDIA_PURPOSES` rules (image ≤ course-image size; video; pdf/file). Test
  `isMediaPurpose` true for new, `mediaKey` prefixes.
- [ ] Implement, pass, commit.

### Task 8: REST routes

**Files:** Create `src/app/api/coach/products/route.ts`,
`.../[productId]/route.ts`, `.../[productId]/{packages,benefits,extras,faqs}/route.ts`,
`.../[productId]/media/route.ts`, `.../[productId]/media/[mediaId]/route.ts`,
`.../[productId]/publish/route.ts`, `.../[productId]/reviews/route.ts`.

**Consumes:** `handle`, `requireActor`, `limitWrites`, `parseBody` from
`src/lib/course-builder/http.ts`; all `coach-products` lib fns.

- [ ] Each route: resolve profile via actor, Zod-validate body, delegate to lib,
  return JSON; ownership failure → 404. Reviews route: `requireActor` (member).
- [ ] Integration test the authz boundary at the route level for one representative
  route (products PATCH by non-owner → 404).
- [ ] Commit: `feat(coach-products): api`.

---

## STAGE 3 — Wizard UI

### Task 9: Product list page + nav rename

**Files:** Modify `layout.tsx` (nav `Pricing`→`My Services`), `pricing/page.tsx`
(heading "My Services"; server-load caller's products; render list with status
badges + edit/preview/delete + "New product"; keep `DiscountCodeList`).

- [ ] Implement; manual verify via preview (list renders, empty state, discount
  section intact).
- [ ] Commit: `feat(coach-products): my services list`.

### Task 10: 8-step wizard

**Files:** Create `src/components/coach/product-wizard/` (`ProductWizard.tsx`
orchestrator + one component per step + `api.ts` client). Route:
`pricing/new/page.tsx` and `pricing/[productId]/edit/page.tsx`.

- [ ] Step components per spec (Type, Basic, Description, Benefits, Packages,
  Media, Availability, SEO/Publish); autosave draft after step 1; wire to APIs;
  media step uses presigned-PUT flow; publish calls publish route with
  validation errors surfaced.
- [ ] "Draft with AI" action on Description/Benefits/Packages/FAQ/SEO via
  `/api/coach/ai-jobs` (reuse course pattern); editable output; never
  auto-publish. If AI-jobs doesn't cleanly extend, ship wizard without it and
  note the follow-up.
- [ ] Manual verify: create → publish a product end to end in preview.
- [ ] Commit: `feat(coach-products): wizard`.

---

## STAGE 4 — Public storefront + reviews

### Task 11: Products section on store page

**Files:** Modify `meet-your-coach/[handle]/page.tsx` — add "Products & Services"
section rendering `getPublishedProductsForProfileId`; cards link to product page.
Additive; existing sections unchanged.

- [ ] Implement; verify existing page unaffected, new section shows published
  products / empty state.
- [ ] Commit.

### Task 12: Product page + reviews UI

**Files:** Create `meet-your-coach/[handle]/[productSlug]/page.tsx`,
`src/components/coach/ProductReviews.tsx`, `ProductReviewForm.tsx`.

- [ ] Fiverr-style layout: hero, rating, trust row (real verification), price
  card, About, What You'll Get, Packages, Gallery (signed media URLs), Reviews
  w/ dimension breakdown + form (posts to reviews route), FAQ, sticky sidebar
  Book (`/coach/checkout?productId=&packageId=`) / Message. `notFound()` on
  unpublished/unknown.
- [ ] Verify end to end in preview; run full `jest` suite green.
- [ ] Commit: `feat(coach-products): public product page + reviews`.

---

## Self-review notes

- Spec coverage: all 7 models (T1), pricing/discount (T2), slug (T3), CRUD/publish
  (T4), reviews (T5), public loaders (T6), media purposes (T7), APIs (T8), wizard
  8 steps + AI (T9–10), store section + product page (T11–12). Covered.
- Out of scope per spec: escrow purchase wiring, verified-purchase gating,
  calendar — not planned here, flagged in spec.
