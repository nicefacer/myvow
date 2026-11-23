# A staged retrieval pipeline, and reranking on the live counselling path

Date: 2026-11-18

## Intent

MyVow answers a member's counselling question from three kinds of grounding:
approved biblical context, their own church's preaching, and pathway modules.
The sermon half of that is retrieved by cosine similarity alone -- the first six
nearest chunks, in distance order, straight into the prompt. The verse half is
not retrieved at all: a three-branch substring match on the member's message
picks a category, and one `KnowledgeBaseArticle` row is read for it, newest
first.

The ask is not "add a reranker". It is to put a named stage in the place where
each later retrieval improvement belongs, so that reranking, a keyword leg,
relevance filters and an evaluation harness each slot into an existing seam
instead of becoming four more edits to `searchSermons`. Reranking is the first
stage built, and it is built on the seam rather than beside it.

The why, in the user's words: a small thing that improves every other thing.

## The current pipeline, as built

`src/app/api/chatrestore/chat/route.ts` assembles grounding in this order, all
of it after `guardChatRequest` so retrieval never runs ahead of the safety
perimeter:

1. `category` from substring tests on the member's message (`cheat`, `affair`,
   `another woman`, `divorce`, `separat`, `withdraw`, `ignore`), else a default.
2. `buildBiblicalContextBlock(category)` -- one approved article, or a
   hardcoded James 1:5 fallback.
3. `searchSermons({ churchId, queryEmbedding })` -- cosine top 6, then
   `buildSermonGrounding`.
4. Pathway module, when the member is on a pathway.

Every source it injects is pushed onto `allowlistSources`, which seeds the
citation allowlist, so the allowlist can only ever contain what the model was
actually shown. The scripture verifier and its retry loop sit downstream of all
of it.

### Three defects this exposes

**Screening culls the final set, not a pool.** `searchSermons` applies
`LIMIT 6` in SQL, then `screenSermonPassages` cuts passages carrying scripture
the corpus cannot vouch for. A passage reduced to nothing is dropped. So a
member can reach the model with two passages when six good ones existed. There
is no backfill, and nothing surfaces it.

**The first stage runs at minimum recall.** The pgvector index is
`ivfflat (lists = 100)` and `ivfflat.probes` is never set anywhere in the
repository, so every query runs at the default of one probe: it scans a single
cluster of roughly one hundredth of the corpus. A reranker can only reorder what
the first stage returns, so this bounds the ceiling of everything built above it.

**There is no way to measure any of this.** The sermon search integration test
asserts cross-church isolation, non-READY and taken-down exclusion, embedding
width and the limit cap. All correctness and safety; nothing about relevance.
No golden question set, no recall or nDCG anywhere in the repository.

## Goals

- A `retrieve()` seam with named stages: candidates, rerank, assemble.
- Cross-encoder reranking on the sermon path, over a candidate pool wider than
  the number of passages finally shown.
- Screening applied across the pool, so the no-backfill defect closes.
- First-stage recall raised, so reranking has a real pool to work on.
- A per-sermon cap, so one sermon cannot fill every slot of an answer.
- Degradation to exactly today's behaviour whenever the reranker is absent,
  slow or failing.
- Stage boundaries a keyword leg, relevance filters and an eval harness can be
  added at without redesign.

## Non-goals

- **Verses are not moved onto the pipeline in this slice.** The seam is built so
  they can be, and that is the next slice. The substring category match stays
  for now.
- **The embedding model is not changed, and the corpus is not re-embedded.**
  Considered and declined: it would mean a pgvector width migration and a full
  re-embed, and a cross-encoder reduces the value of a stronger first-stage
  model, since the first stage only has to get the right passage into a pool of
  twenty. Buying it before retrieval can be measured would be buying something
  unverifiable.
- **No keyword or BM25 leg in this slice.** `candidates.ts` is shaped to take
  one.
- **No evaluation harness in this slice.** See the accepted risk below.
- `rag_backend/` is not touched. It remains unwired.

## Anti-goals

Things that would make this a failure even if reranking worked:

- **A member in distress getting no answer because a reranker was down.**
  Grounding is an enhancement. Every added hop degrades rather than raises.
- **The tenancy boundary becoming easier to get wrong.** `churchId` is applied
  twice in `searchSermons` -- to the denormalised column and again in the join
  -- deliberately, and the regression test plants another church's chunk as the
  nearer match. Nothing here may weaken that.
- **Screening stopping being the last word before a passage is shown.**
- **Latency a member in crisis feels.** A hop that sometimes costs seconds is
  worse than slightly worse ordering.
- **Making the next four improvements harder than they are today.** If the
  keyword leg or the eval harness would still need surgery on `searchSermons`
  afterwards, this slice failed at its actual purpose.

## Constraints

- Retrieval must stay after `guardChatRequest`.
- Prisma has no vector type; the similarity SQL stays raw.
- `EMBEDDING_DIMENSIONS` (default 384) is the single source of truth for vector
  width, read from `embedding-config.ts`. Nothing new may hardcode a width.
- Only `READY`, not-taken-down sermons are ever visible.
- `MAX_SEARCH_LIMIT = 50` caps any one query.
- Embeddings are served by a self-hosted Text Embeddings Inference host via
  `EMBEDDINGS_BASE_URL`, with an OpenAI-compatible fallback.
- **Sermon text is reranked only on MyVow's own infrastructure.** `SermonChunk`
  is `REGIONAL` in `src/lib/residency/classification.ts`; a hosted reranker
  would be a new subprocessor and a cross-border transfer. The reranker takes no
  vendor fallback.
- Plain ASCII only in this repository; non-ASCII is transliterated.

## Approaches

**Source adapters.** A generic `RetrievalSource` interface; `searchSermons`
wrapped as one source, a verse source beside it, `retrieve()` asking each.
Clean symmetry and a natural home for a keyword source. Declined: it puts a
generic interface in front of the one function whose filter is a cross-tenant
security boundary. Today `churchId` cannot be omitted because the SQL sits at
the call site; behind an adapter it becomes a field on a generic options object
that a later source might not require.

**Stage modules (chosen).** The stage is the unit, not the source.
`searchSermons` keeps its SQL, its doubled filter and its screening untouched,
and is simply asked for a wider pool. Candidates, reranking and assembly become
independently testable modules composed by a thin `retrieve()`. A keyword leg
becomes another function in `candidates.ts`; filters become candidate
parameters; an eval harness drives `retrieve()` end to end.

**LLM-as-reranker.** The app already calls an LLM, so scoring candidates with
it looks free. Declined: seconds of latency on a crisis path, and
non-determinism that would leave the eval harness unable to separate a
retrieval regression from model drift.

## Decisions

### Module layout

```
src/lib/retrieval/
  types.ts       Candidate, RetrievalResult, provenance
  candidates.ts  overfetch per corpus, tagged by provenance
  rerank.ts      TEI /rerank adapter; timeout, degrade to first-stage order
  assemble.ts    per-sermon cap, final k, ordering
  pipeline.ts    retrieve() -- composes the above
```

`searchSermons` is not moved, renamed or wrapped. It gains callers that pass a
larger `limit`. Its security filter, its screening call and its tests stay as
they are.

### A candidate carries its provenance and both scores

`Candidate` holds the passage text, where it came from, the first-stage score,
and the rerank score once one exists. Provenance is required rather than
optional: assembly applies source-specific rules, the citation allowlist needs
to know what it is being handed, and an eval harness has to report per source.
A later keyword leg produces candidates with no first-stage cosine score, so
that field is nullable from the start rather than retrofitted.

### Pool of 20, final 6, at most 2 per sermon

`searchSermons` is asked for 20. Screening runs across all 20 inside it, exactly
as it does now. Survivors go to the reranker. The top 6 by rerank score are
assembled, with any single sermon contributing at most 2.

Six matches today's `DEFAULT_SEARCH_LIMIT`, so the number of passages reaching
the prompt does not change in this slice -- only which six, and the fact that
six are now actually likely to arrive. The per-sermon cap is new: cosine order
readily returns several adjacent chunks of one sermon, which reads as thorough
and is in fact narrow.

All three are env-overridable (`RETRIEVAL_CANDIDATE_POOL`,
`RETRIEVAL_FINAL_K`, `RETRIEVAL_PER_SERMON_CAP`) because they are starting
parameters to be tuned against real counselling questions, not settled values.
The pool stays within `MAX_SEARCH_LIMIT`.

### The reranker is a cross-encoder on the TEI host

`rerank.ts` POSTs to `/rerank` on `RERANK_BASE_URL` with a query and the
candidate texts, and receives index and score pairs -- the same shape and the
same posture as `teiEmbed` in `src/lib/sermons/ai.ts`, which calls TEI's native
`/embed`. A separate base URL from `EMBEDDINGS_BASE_URL`, because a reranker is
a different model and will often be a different process or host.

**Unset `RERANK_BASE_URL` means the stage is off**, and `retrieve()` returns the
first-stage order. This is the rollout path: ship the pipeline with the stage
off, turn it on with one variable.

With the stage off the pipeline is *not* identical to today, and that is worth
being precise about. The pool still widens to 20 and screening still runs across
all 20, so a member whose answer is thinned to two passages today can receive six
once this ships, before any reranker exists. That is the no-backfill fix, and it
is the only behaviour change in the stage-off path. Ordering is unchanged
(cosine), and the per-sermon cap does not apply (see below).

### Every failure degrades to first-stage order

`rerank.ts` carries its own timeout (`RERANK_TIMEOUT_MS`, default 2000) and
returns first-stage order on any timeout, non-2xx, malformed body, or score
array whose length does not match the input. It never throws into the route.
The route's existing `try/catch` around grounding stays as the outer net.

A degraded rerank is logged by failure class only, never with the member's
words or the passage text -- matching how the rest of this path logs.

### First-stage recall: migrate the index to HNSW

The index becomes HNSW with `vector_cosine_ops`, replacing
`ivfflat (lists = 100)`.

HNSW rather than setting `ivfflat.probes`: probes is a session setting, so it
needs `SET LOCAL` inside a transaction, which means wrapping the `$queryRaw` in
`searchSermons` in a `$transaction` purely to carry a tuning knob -- a change to
the one function this design otherwise leaves alone. HNSW has materially better
recall at its defaults, needs no per-query setting, and suits a corpus of this
size. The cost is a slower build and more memory, neither of which binds here.

This is its own migration, separable from the rest of the slice, and it must
follow the pattern the existing migrations document: the pgvector index is
invisible to Prisma's differ, so a generated migration that drops it has to
have that drop removed by hand.

### The route calls `retrieve()`

Step 3b of the route swaps `searchSermons` plus `buildSermonGrounding` for
`retrieve()` and `buildSermonGrounding` over its result. The ordering of the
grounding steps, the position after `guardChatRequest`, the `allowlistSources`
pushes and the surrounding `try/catch` do not change.

### Accepted risk: this ships unmeasured

The honest sequence would have built the eval harness first; relevance work
without it is unverifiable, and the probes defect is proof that silent
degradation already happens here. The user chose reranking first, with the
harness to follow. This design's answer is that `retrieve()` is a single seam an
eval harness can drive end to end, and that the inert-by-default rollout means
the stage can be turned off in one variable if it proves worse. Recorded here so
the next slice is not a surprise.

## Deploying this

No new required configuration. With nothing set, the pipeline runs inert and
behaves as today.

### Optional environment

- `RERANK_BASE_URL` -- reranker host root. Unset disables the stage.
- `RERANK_MODEL` -- model id for the OpenAI-compatible path; ignored by a native
  TEI server serving one model.
- `RERANK_API_KEY` -- omit for a self-hosted server needing no auth.
- `RERANK_TIMEOUT_MS` -- default 2000.
- `RETRIEVAL_CANDIDATE_POOL` -- default 20, capped at `MAX_SEARCH_LIMIT`.
- `RETRIEVAL_FINAL_K` -- default 6.
- `RETRIEVAL_PER_SERMON_CAP` -- default 2.

The HNSW migration runs with the rest. On a large existing corpus the index
build is the slow part of the deploy.

## Decided: the reranker is self-hosted, and only self-hosted

Sermon chunk text is personal data by this repository's own rule.
`src/lib/residency/classification.ts` marks `SermonChunk` as `REGIONAL`, and the
`Sermon` model records that a transcript "names identifiable people and
describes their circumstances". Reranking requires sending that text to whatever
serves `/rerank`.

This is why the reranker's host is not simply an implementation detail:

- **Self-hosted beside the TEI embedding host.** No new egress, no new
  subprocessor, and it matches why embeddings are self-hosted in the first
  place. Costs a model to stand up and keep running.
- **A hosted reranking API.** Less to operate, likely better quality per unit
  of effort. But it sends a congregation's preaching, and the circumstances of
  named individuals, to a third party -- which is a subprocessor question and a
  cross-border transfer question, not a performance one.

**The decision is self-hosted only.** Sermon text does not leave MyVow's
infrastructure to be reranked.

What this binds in the code: `rerank.ts` has **no hosted fallback of any kind**.
With `RERANK_BASE_URL` unset the stage is off and `retrieve()` returns
first-stage order. There is deliberately no path where an unconfigured
environment reaches a vendor instead -- which is the shape the embedding adapter
has, and the reason it is a problem (below). A test asserts that an unset base
URL disables the stage rather than selecting a default host.

If a hosted reranker is ever wanted, it is not a config change. It needs an
entry in the business associate ledger, a residency note, and a decision made
in the open.

Related and separate: `clientFor` in `src/lib/sermons/ai.ts` already falls back
to OpenAI when `EMBEDDINGS_BASE_URL` is unset. In an environment that has not
been pointed at the self-hosted host, ingestion therefore sends transcript text
to OpenAI. That is existing behaviour, outside this slice, and it should be
looked at on its own.

## Decisions settled during the builder check

These were gaps a builder would have had to guess at. Recorded as the author's
calls, not as anything the user chose:

- **`assemble.ts` returns `SermonHit[]`, not a new type.** `Candidate` carries a
  `SermonHit` payload plus provenance and scores, and assembly unwraps it. This
  is what lets the claim "the `allowlistSources` pushes and
  `buildSermonGrounding` do not change" actually be true -- grounding needs
  `sermonTitle` and `preacher` for attribution, and attribution is a liability
  requirement, not a nicety.
- **`retrieve()` is sermon-only in this slice, but takes a source set.** The
  parameter exists from the start so adding the verse source is an argument
  rather than a signature change.
- **The per-sermon cap applies only when reranking actually ran.** With the
  stage off, the stage-off path stays as close to today as the no-backfill fix
  allows; a cap applied to cosine order would be a second, unmeasured behaviour
  change arriving with no reranker to justify it.

## What is left to the builder

- The internal signatures of the stage modules, and where the env reading lives
  (one config module beside them, or per stage).
- The test double for the reranker, and whether `rerank.ts` takes an injected
  adapter the way `SermonAiAdapter` does. The existing adapter pattern is the
  obvious precedent.
- Whether the per-sermon cap is applied before or after taking the final k, and
  what happens when the cap leaves fewer than k passages. Either is defensible;
  pick one and test it.
- Log lines and their failure classes.
- Whether `retrieve()` takes the query embedding or computes it. The route
  embeds today.
