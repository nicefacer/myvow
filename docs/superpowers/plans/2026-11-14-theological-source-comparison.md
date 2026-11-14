# Theological Source Comparison Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A preacher asks a hard biblical question and gets a research brief --
the passages, the positions serious people hold, who holds them, what each
argues from, and where the disagreement really sits -- instead of one retrieved
sermon presented as the final word.

**Architecture:** Curated question -> positions -> named holders -> arguments,
each argument's citations verified against the verse corpus. Retrieval ranks
across every source the reader may see, from both `sermon_chunks` (published
sermons) and `source_passages` (institutional works), in one `UNION`. One
visibility predicate, three renderings, one file.

**Tech Stack:** Next.js 15, Prisma 5 + PostgreSQL 16 with pgvector, TypeScript
5, Jest 29. Embeddings are the existing self-hosted BAAI/bge-small-en-v1.5 at
384 dimensions.

**Spec:** `docs/superpowers/specs/2026-11-14-theological-source-comparison-design.md`

## Global Constraints

- **Cross-tenant reads are the point AND the risk.** Every read of comparable
  material builds its predicate from `src/lib/theology/visibility.ts`. Never
  hand-write a visibility clause at a call site.
- **Nothing is shared by default.** A sermon is comparable only once a church
  publishes it, per sermon, with a fresh rights attestation. The ingestion
  attestation does not cover redistribution.
- **`PRIVATE` is never comparable material**, at any scope, including the
  owner's.
- **Published sermon text is never copied.** A sermon-backed source points at
  `sermon_chunks`. A trigger refuses a `source_passages` row attached to one.
- **A SCRIPTURE evidence row's text comes from `scripture_verses`**, never from
  the stored `argument`, which is blanked on read.
- **Citation overlap is never reported as agreement.** Contested, distinctive,
  mix, traditions. Agreement statements are editorial and labelled as such.
- **The audit row stores a query hash, never the query text.**
- New models MUST be added to `src/lib/residency/classification.ts` or the
  residency completeness test fails. That failure is the system working.
- Schema changes follow `docs/schema-changes.md`; `npm run db:check` after the
  migration. A new pgvector index must be registered in
  `scripts/check-migration-drift.ts`.
- Plain ASCII only: `--`, not an em dash.
- Verify with `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` -- piping into
  `head` reports head's status, not the compiler's.
- Commit after every task. `npm test` before each commit.

---

### Task 1: Schema and migration

- [x] **Step 1: Models and enums**

Nine models in `prisma/schema.prisma`: `TheologicalTradition`,
`SourceOrganisation`, `TheologicalSource`, `SourcePassage`,
`TheologicalQuestion`, `TheologicalPosition`, `PositionHolder`,
`PositionEvidence`, `ComparisonBriefRun`. Six enums. Back-relations on `Church`
and `Sermon`, plus `Church.theologyComparisonScope`.

- [x] **Step 2: Hand-written migration**

`prisma/migrations/20261114120000_theological_source_comparison/`. Generated
shape plus, by hand: the four CHECK constraints, the three triggers, the
`ivfflat` index, and `ENABLE`/`FORCE ROW LEVEL SECURITY` with no permissive
policy on all nine tables (fail-closed, matching Phase 3).

- [x] **Step 3: Residency classification**

`TheologicalTradition` is `GLOBAL`; the rest `REGIONAL`, each with its reason.

- [x] **Step 4: Register the vector index as expected-unexpressible**

`scripts/check-migration-drift.ts`. Confirm `npm run db:check` reports no drift.

### Task 2: The visibility boundary

- [x] `src/lib/theology/visibility.ts` -- pure. `resolveComparisonScope`,
  `sourceIsVisible`, `visibilitySql`, `visibilityWhere`,
  `parseChurchComparisonScope`.
- [x] `__tests__/theology-visibility.test.ts` -- including the block that walks
  every band and owner across five scopes and asserts the three renderings
  agree.

### Task 3: Scripture versus interpretation

- [x] `src/lib/theology/evidence.ts` -- `canonicaliseCitations`,
  `resolveEvidence`, `countByKind`, `describeKind`.
- [x] `__tests__/theology-evidence.test.ts` -- the central test writes a
  SCRIPTURE row whose stored argument is a plausible but wrong rendering of the
  verse and asserts that text never reaches the output.

### Task 4: Agreement and disagreement

- [x] `src/lib/theology/analysis.ts` -- `analysePositions`, `briefCaveats`,
  `citationsOf`, `describeMix`.
- [x] `__tests__/theology-analysis.test.ts` -- including the negative test that
  the computed analysis never says "agree" or "consensus".

### Task 5: Cross-source retrieval

- [x] `src/lib/theology/search.ts` -- the `UNION` over `source_passages` and
  `sermon_chunks`, with the visibility predicate applied to the ranked row and
  again to the source row, and screening through
  `src/lib/sermons/scripture-check.ts`.

### Task 6: Curated questions

- [x] `src/lib/theology/questions.ts` -- `listQuestions`,
  `findQuestionForQuery`, `loadQuestionBrief`, `resolveAnchorScripture`,
  `corpusVerseResolver`. Out-of-scope holders and their arguments are dropped.

### Task 7: The engine

- [x] `src/lib/theology/comparison.ts` -- `compare`, `hashQuery`,
  `normaliseQuery`.
- [x] `src/lib/theology/grounding.ts` -- `buildComparisonGrounding`.
- [x] `__tests__/theology-grounding.test.ts`.

### Task 8: The write path

- [x] `src/lib/theology/sources.ts` -- `ensureChurchOrganisation`,
  `publishSermon`, `registerSource`, `setSourceVisibility`, `withdrawSource`,
  `withdrawSourcesForSermon`.
- [x] Wire `withdrawSourcesForSermon` into `src/lib/sermons/takedown.ts`.
- [x] `__tests__/theology-sources.test.ts`.

### Task 9: Institutional source indexing

- [x] `src/lib/theology/indexing.ts` -- `indexSource`, `checkSourceScripture`,
  `MAX_SOURCE_CHARS`. Reuses `chunkTranscript` and the sermon embedding
  adapter; `READY` is written last.
- [x] `src/app/api/church/[churchId]/theology/sources/[sourceId]/index/route.ts`
  (POST). Inline rather than a job row -- see the spec for why.

### Task 10: Routes and surface

- [x] `src/app/api/theology/questions/route.ts` (GET).
- [x] `src/app/api/theology/compare/route.ts` (POST -- not GET; the question
  text must stay out of access logs and browser history).
- [x] `src/app/api/church/[churchId]/theology/sources/route.ts` (GET, POST).
- [x] `src/app/api/church/[churchId]/theology/sources/[sourceId]/route.ts`
  (PATCH, DELETE).
- [x] `src/lib/theology/viewer.ts`, `src/components/theology/*`,
  `src/app/(main)/theology/compare/page.tsx`.

### Task 11: Seed data

- [x] `scripts/seed-theology.ts`, `npm run theology:seed`. Thirteen traditions
  across eight families, and the divorce-and-remarriage question with four
  positions and nineteen arguments. Every citation is checked against
  `scripture_verses` as it is written and dropped with a warning if the corpus
  cannot vouch for it.
- [x] Deliberately creates no sources and no holders. A holder must point at a
  real work somebody can go and read; inventing a citation to make a demo look
  fuller is the dishonesty this feature exists to remove. The seeded question
  therefore reports, truthfully, that nobody reachable is recorded as holding
  each view.

### Task 12: The tenancy regression suite

- [x] `__tests__/theology-comparison.integration.test.ts`. Church B's `TENANT`
  and `PRIVATE` passages are constructed to be the NEAREST vector match to
  church A's query, so a leak ranks first and unmistakably; B's
  `SHARED_RESEARCH` passage must come back in the same query, or the engine is
  passing by being broken.

---

### Task 13: The church-facing surfaces

All three in the church portal, not in ChatRestore.

- [x] `src/lib/theology/curation.ts` -- questions, positions, holders and
  evidence, every row resolved by `(id AND churchId)`. A holder's `sourceId` is
  resolved against the curating church's own scope, and an unreachable source
  gets the same refusal as a nonexistent one.
- [x] Routes under `/api/church/[churchId]/theology/questions/...`, plus
  `curation-options` for the pickers and `_auth.ts` for the shared check.
- [x] `src/lib/theology/settings.ts` and
  `/api/church/[churchId]/theology/settings` (GET, PATCH).
- [x] `src/lib/theology/chat.ts`, wired into the ChatRestore turn as step 3c.
  Fires only on a curated-question match; records no audit row otherwise.
  Allowlist widened by citation only.
- [x] `src/components/church/TheologyCurator.tsx`,
  `src/components/church/TheologyComparisonSettings.tsx`, both mounted in
  `src/app/church/dashboard/page.tsx`.
- [x] `__tests__/theology-curation.integration.test.ts` (37 tests),
  `__tests__/theology-chat.integration.test.ts` (21 tests).

## Remaining work

- [ ] **A platform-level curation surface.** Staff curate the shared corpus
  through `npm run theology:seed`; there is no admin screen for it.
