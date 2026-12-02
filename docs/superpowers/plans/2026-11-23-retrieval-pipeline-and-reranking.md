# Staged Retrieval Pipeline and Reranking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put a staged retrieval pipeline behind the chat route's sermon grounding, with a self-hosted cross-encoder reranking a wide candidate pool down to the passages the model is shown.

**Architecture:** Stages, not sources. `searchSermons` keeps its raw SQL, its doubled `churchId` filter and its screening call exactly as they are, and is simply asked for a wider pool. New modules under `src/lib/retrieval/` own candidate gathering, reranking and assembly, composed by a thin `retrieve()`. The reranker is off unless a self-hosted base URL is set, and degrades to first-stage order on every failure.

**Tech Stack:** TypeScript, Next.js App Router, Prisma with raw SQL for pgvector, Jest. The reranker is reached over HTTP against a self-hosted Text Embeddings Inference host, following the `teiEmbed` pattern in `src/lib/sermons/ai.ts`.

**Spec:** `docs/superpowers/specs/2026-11-18-retrieval-pipeline-and-reranking-design.md`

## Global Constraints

- Plain ASCII only in this repository; non-ASCII is transliterated.
- `searchSermons` in `src/lib/sermons/search.ts` is not modified. Its SQL, its two `churchId` applications, its status and takedown filters, its width check and its `screenSermonPassages` call stay as they are. Only its callers change.
- Sermon text is reranked only on MyVow's own infrastructure. `rerank.ts` has no vendor fallback of any kind; with `RERANK_BASE_URL` unset the stage is off.
- Retrieval stays after `guardChatRequest` in the chat route. Its position does not move.
- `EMBEDDING_DIMENSIONS` from `src/lib/sermons/embedding-config.ts` is the single source of truth for vector width. Nothing new hardcodes a width.
- The candidate pool never exceeds `MAX_SEARCH_LIMIT` (50) from `src/lib/sermons/search.ts`.
- Defaults: candidate pool 20, final k 6, per-sermon cap 2, rerank timeout 2000ms.
- Logs carry failure classes only, never a member's words or passage text.

## Review Focus

Five conditions the spec implies that a naive implementation would not exercise. Each has a test in the task that owns the code.

1. **The reranker returns scores that do not line up with the input** -- wrong length, a repeated index, an index out of range. A passage would be paired with another passage's score, and assembly would then attribute one preacher's words to another sermon. Expected: treated as a failed rerank, degrade to first-stage order. (Task 2)
2. **A score is non-finite** (`NaN`, `Infinity`, `null` in the array). A comparator over `NaN` leaves the order unspecified, so the member silently gets an arbitrary selection. Expected: treated as a failed rerank. (Task 2)
3. **The reranker hangs.** Expected: abandoned at the timeout, first-stage order used, the member still answered. (Task 2)
4. **Fewer candidates than the final k, or none at all** -- a church with a small or empty corpus. Expected: however many exist, with no error and no padding. (Task 4)
5. **Every candidate screened away.** `searchSermons` can return nothing after screening. Expected: `retrieve()` yields no hits, `buildSermonGrounding` yields null, and the member is answered without sermon grounding. (Task 5)

---

### Task 1: Config and types

**Files:**
- Create: `src/lib/retrieval/config.ts`
- Create: `src/lib/retrieval/types.ts`
- Test: `__tests__/retrieval-config.test.ts`

**Interfaces:**
- Consumes: `MAX_SEARCH_LIMIT`, `SermonHit` from `src/lib/sermons/search.ts`.
- Produces:
  - `type Provenance = 'sermon'`
  - `interface Candidate { text: string; provenance: Provenance; firstStageScore: number | null; rerankScore: number | null; hit: SermonHit }`
  - `interface RetrievalResult { hits: SermonHit[]; reranked: boolean }`
  - `candidatePool(): number`, `finalK(): number`, `perSermonCap(): number`, `rerankTimeoutMs(): number`, `rerankBaseUrl(): string | undefined`, `rerankModel(): string`, `rerankApiKey(): string | undefined`

Config is read through functions rather than module constants, unlike `embedding-config.ts`, so tests can set `process.env` and observe clamping without module-registry games. Note the deviation in a comment.

- [ ] **Step 1: Write the failing tests**

```ts
describe('retrieval config', () => {
  it('defaults to a pool of 20, final k of 6, cap of 2, timeout of 2000', () => {
    expect([candidatePool(), finalK(), perSermonCap(), rerankTimeoutMs()]).toEqual([20, 6, 2, 2000])
  })

  it('clamps the pool to MAX_SEARCH_LIMIT', () => {
    process.env.RETRIEVAL_CANDIDATE_POOL = '500'
    expect(candidatePool()).toBe(MAX_SEARCH_LIMIT)
  })

  it('clamps final k to the pool, so k can never exceed what is fetched', () => {
    process.env.RETRIEVAL_CANDIDATE_POOL = '4'
    process.env.RETRIEVAL_FINAL_K = '50'
    expect(finalK()).toBe(4)
  })

  it.each(['0', '-3', 'abc', '2.5', ''])('falls back to the default for %p', (raw) => {
    process.env.RETRIEVAL_CANDIDATE_POOL = raw
    expect(candidatePool()).toBe(20)
  })

  it('reports no reranker when RERANK_BASE_URL is unset', () => {
    delete process.env.RERANK_BASE_URL
    expect(rerankBaseUrl()).toBeUndefined()
  })
})
```

Restore `process.env` in `afterEach`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/retrieval-config.test.ts`
Expected: FAIL, cannot find module `src/lib/retrieval/config`.

- [ ] **Step 3: Implement `config.ts` and `types.ts`**

Each reader parses its env var, rejects anything not a positive integer, and clamps. `finalK()` clamps against `candidatePool()`, not against the raw env value.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest __tests__/retrieval-config.test.ts` -- Expected: PASS
Run: `npm run typecheck` -- Expected: no errors

- [ ] **Step 5: Commit**

```bash
git add src/lib/retrieval/config.ts src/lib/retrieval/types.ts __tests__/retrieval-config.test.ts
git commit -m "feat(retrieval): config readers and candidate types"
```

---

### Task 2: The reranker adapter

**Files:**
- Create: `src/lib/retrieval/rerank.ts`
- Test: `__tests__/retrieval-rerank.test.ts`

**Interfaces:**
- Consumes: Task 1's `Candidate`, `rerankBaseUrl()`, `rerankModel()`, `rerankApiKey()`, `rerankTimeoutMs()`.
- Produces:
  - `interface RerankAdapter { score(query: string, texts: string[]): Promise<number[]> }` -- scores in input order
  - `const teiRerankAdapter: RerankAdapter`
  - `async function rerankCandidates(query: string, candidates: Candidate[], adapter?: RerankAdapter): Promise<{ candidates: Candidate[]; reranked: boolean }>`

`rerankCandidates` never throws. On success it returns candidates sorted by descending `rerankScore` with `reranked: true`. On the stage being off, or on any failure, it returns the input array untouched with `reranked: false`.

`teiRerankAdapter` POSTs `{ query, texts, model }` to `<base>/rerank` and maps the response's index and score pairs back into input order. It uses `AbortSignal.timeout(rerankTimeoutMs())`.

- [ ] **Step 1: Write the failing tests**

```ts
const cands = (n: number) => /* n Candidates, text 'c0'..., descending firstStageScore */

describe('rerankCandidates', () => {
  it('is off, and reports it, when no base URL is set', async () => {
    delete process.env.RERANK_BASE_URL
    const out = await rerankCandidates('q', cands(3))
    expect(out.reranked).toBe(false)
    expect(out.candidates.map((c) => c.text)).toEqual(['c0', 'c1', 'c2'])
  })

  it('reorders by score and records each score on its own candidate', async () => {
    const adapter = { score: async () => [0.1, 0.9, 0.5] }
    const out = await rerankCandidates('q', cands(3), adapter)
    expect(out.reranked).toBe(true)
    expect(out.candidates.map((c) => c.text)).toEqual(['c1', 'c2', 'c0'])
    expect(out.candidates.map((c) => c.rerankScore)).toEqual([0.9, 0.5, 0.1])
  })

  // REGRESSION, Review Focus 1: a mis-paired score attributes one preacher's
  // words to another sermon. Degrade rather than guess.
  it.each([
    ['too few scores', [0.1, 0.2]],
    ['too many scores', [0.1, 0.2, 0.3, 0.4]],
    ['an empty array', []],
  ])('degrades on %s', async (_label, scores) => {
    const out = await rerankCandidates('q', cands(3), { score: async () => scores })
    expect(out.reranked).toBe(false)
    expect(out.candidates.map((c) => c.text)).toEqual(['c0', 'c1', 'c2'])
  })

  // Review Focus 2
  it.each([[NaN], [Infinity], [null as unknown as number]])(
    'degrades when a score is %p',
    async (bad) => {
      const out = await rerankCandidates('q', cands(3), { score: async () => [0.5, bad, 0.1] })
      expect(out.reranked).toBe(false)
    }
  )

  it('degrades when the adapter rejects, and does not throw', async () => {
    const out = await rerankCandidates('q', cands(2), {
      score: async () => { throw new Error('upstream down') },
    })
    expect(out.reranked).toBe(false)
    expect(out.candidates).toHaveLength(2)
  })

  // Review Focus 3
  it('degrades when the adapter exceeds the timeout', async () => {
    process.env.RERANK_TIMEOUT_MS = '10'
    const out = await rerankCandidates('q', cands(2), {
      score: () => new Promise((resolve) => setTimeout(() => resolve([0.9, 0.1]), 200)),
    })
    expect(out.reranked).toBe(false)
  })

  it('returns an empty list unchanged without calling the adapter', async () => {
    const score = jest.fn()
    const out = await rerankCandidates('q', [], { score })
    expect(score).not.toHaveBeenCalled()
    expect(out.candidates).toEqual([])
  })
})

describe('teiRerankAdapter', () => {
  it('REGRESSION: never reaches a vendor when no base URL is set', async () => {
    delete process.env.RERANK_BASE_URL
    const fetchSpy = jest.spyOn(globalThis, 'fetch')
    await rerankCandidates('q', cands(2))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('posts to <base>/rerank and maps scores back into input order', async () => {
    process.env.RERANK_BASE_URL = 'http://rerank.internal'
    mockFetchJson([{ index: 1, score: 0.8 }, { index: 0, score: 0.2 }])
    await expect(teiRerankAdapter.score('q', ['a', 'b'])).resolves.toEqual([0.2, 0.8])
    expect(fetchUrl()).toBe('http://rerank.internal/rerank')
  })

  it('rejects on a non-2xx response', async () => {
    process.env.RERANK_BASE_URL = 'http://rerank.internal'
    mockFetchStatus(503)
    await expect(teiRerankAdapter.score('q', ['a'])).rejects.toThrow()
  })
})
```

The timeout test asserts the wrapper's own deadline, so `rerankCandidates` races the adapter against `rerankTimeoutMs()` rather than relying only on `AbortSignal` inside the adapter.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/retrieval-rerank.test.ts`
Expected: FAIL, cannot find module `src/lib/retrieval/rerank`.

- [ ] **Step 3: Implement `rerank.ts`**

Validation order in `rerankCandidates`: stage off, then empty input, then adapter call under a timeout race, then score array length equals candidate count, then every score finite. Any failure logs one line naming the class (`disabled`, `timeout`, `http`, `shape`, `non-finite`, `error`) and returns first-stage order.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest __tests__/retrieval-rerank.test.ts` -- Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/retrieval/rerank.ts __tests__/retrieval-rerank.test.ts
git commit -m "feat(retrieval): self-hosted cross-encoder reranker that degrades to cosine order"
```

---

### Task 3: Candidate gathering

**Files:**
- Create: `src/lib/retrieval/candidates.ts`
- Test: `__tests__/retrieval-candidates.test.ts`

**Interfaces:**
- Consumes: `searchSermons` and `SermonHit` from `src/lib/sermons/search.ts`; Task 1's `Candidate` and `candidatePool()`.
- Produces: `async function sermonCandidates(input: { churchId: string; queryEmbedding: number[]; limit?: number }): Promise<Candidate[]>`

One function per corpus. A keyword leg and a verse source become further functions in this file; nothing about this signature changes when they arrive.

- [ ] **Step 1: Write the failing test**

Mock `@/lib/sermons/search`.

```ts
describe('sermonCandidates', () => {
  it('asks searchSermons for the whole candidate pool, not the final k', async () => {
    await sermonCandidates({ churchId: CHURCH, queryEmbedding: VEC })
    expect(searchSermons).toHaveBeenCalledWith(
      expect.objectContaining({ churchId: CHURCH, limit: 20 })
    )
  })

  it('tags each hit with its provenance and first-stage score, and carries the hit', async () => {
    mockHits([{ ...hit, content: 'a', similarity: 0.7 }])
    const [c] = await sermonCandidates({ churchId: CHURCH, queryEmbedding: VEC })
    expect(c).toEqual(
      expect.objectContaining({
        text: 'a',
        provenance: 'sermon',
        firstStageScore: 0.7,
        rerankScore: null,
      })
    )
    expect(c.hit.sermonTitle).toBe(hit.sermonTitle)
  })

  it('preserves the order searchSermons returned', async () => {
    mockHits([{ ...hit, content: 'a' }, { ...hit, content: 'b' }])
    const out = await sermonCandidates({ churchId: CHURCH, queryEmbedding: VEC })
    expect(out.map((c) => c.text)).toEqual(['a', 'b'])
  })

  it('returns an empty list for a church with nothing ingested', async () => {
    mockHits([])
    await expect(sermonCandidates({ churchId: CHURCH, queryEmbedding: VEC })).resolves.toEqual([])
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/retrieval-candidates.test.ts`
Expected: FAIL, cannot find module `src/lib/retrieval/candidates`.

- [ ] **Step 3: Implement `sermonCandidates` in `src/lib/retrieval/candidates.ts`**

A map over the hits. `limit` defaults to `candidatePool()`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest __tests__/retrieval-candidates.test.ts` -- Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/retrieval/candidates.ts __tests__/retrieval-candidates.test.ts
git commit -m "feat(retrieval): sermon candidate gathering over the full pool"
```

---

### Task 4: Assembly

**Files:**
- Create: `src/lib/retrieval/assemble.ts`
- Test: `__tests__/retrieval-assemble.test.ts`

**Interfaces:**
- Consumes: Task 1's `Candidate`, `SermonHit`, `finalK()`, `perSermonCap()`.
- Produces: `function assemble(candidates: Candidate[], opts?: { finalK?: number; perSermonCap?: number }): SermonHit[]`

Returns `SermonHit[]`, not a new type, so `buildSermonGrounding` and the route's `allowlistSources` pushes are genuinely unchanged -- grounding needs `sermonTitle` and `preacher` for attribution.

The cap is applied while taking, not after: walk the candidates in the order given, skip one whose sermon already has `perSermonCap` passages taken, stop at `finalK`. A cap that starves the result yields fewer than `finalK` rather than back-filling from a capped sermon. `perSermonCap: Infinity` disables the cap, which is how Task 5 expresses "no cap when reranking did not run".

> **REVERSED by the final whole-branch review (Ruling 19, commit 02133c48).**
> The no-back-fill rule above was wrong and no longer describes the code.
> Taken literally it meant that, once `RERANK_BASE_URL` was set, a church whose
> READY corpus is a single sermon received 2 passages where it previously
> received 6 -- recreating this plan's own motivating defect ("a member can
> reach the model with two passages when six good ones existed") for the
> churches least able to absorb it, and silently, since nothing distinguished
> cap-starvation from a thin corpus. `assemble` is now two-pass: pass 1 takes
> candidates whose sermon is under the cap and stops at `finalK`; pass 2, only
> if short, appends the skipped candidates in input order until `finalK`.
> Diversity is preserved wherever diversity exists, and nothing is withheld
> when it does not. The step-1 test below that asserts "returns fewer than k
> rather than exceeding the cap to fill it" was inverted accordingly.

- [ ] **Step 1: Write the failing test**

```ts
describe('assemble', () => {
  it('takes the first k in the order given', () => {
    expect(assemble(cands(10), { finalK: 6, perSermonCap: 99 })).toHaveLength(6)
  })

  it('unwraps to SermonHit, dropping the candidate envelope', () => {
    const [out] = assemble(cands(1))
    expect(out).toEqual(hitFor('c0'))
    expect(out).not.toHaveProperty('provenance')
    expect(out).not.toHaveProperty('rerankScore')
  })

  it('allows no more than the cap from one sermon, and keeps the best of them', () => {
    // four passages of sermon A, then one of B
    const out = assemble(fromSermons(['A', 'A', 'A', 'A', 'B']), { finalK: 6, perSermonCap: 2 })
    expect(out.map((h) => h.sermonId)).toEqual(['A', 'A', 'B'])
  })

  it('skips past a capped sermon to reach a later one', () => {
    const out = assemble(fromSermons(['A', 'A', 'A', 'B', 'C']), { finalK: 3, perSermonCap: 2 })
    expect(out.map((h) => h.sermonId)).toEqual(['A', 'A', 'B'])
  })

  // Review Focus 4
  it('returns fewer than k when fewer candidates exist', () => {
    expect(assemble(cands(2), { finalK: 6 })).toHaveLength(2)
  })

  it('returns nothing for no candidates', () => {
    expect(assemble([])).toEqual([])
  })

  it('returns fewer than k rather than exceeding the cap to fill it', () => {
    const out = assemble(fromSermons(['A', 'A', 'A', 'A']), { finalK: 4, perSermonCap: 2 })
    expect(out).toHaveLength(2)
  })

  it('applies no cap when the cap is Infinity', () => {
    const out = assemble(fromSermons(['A', 'A', 'A']), { finalK: 6, perSermonCap: Infinity })
    expect(out).toHaveLength(3)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/retrieval-assemble.test.ts`
Expected: FAIL, cannot find module `src/lib/retrieval/assemble`.

- [ ] **Step 3: Implement `assemble` in `src/lib/retrieval/assemble.ts`**

A single pass with a `Map<string, number>` of per-sermon counts. No sorting: the caller has already ordered the candidates.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest __tests__/retrieval-assemble.test.ts` -- Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/retrieval/assemble.ts __tests__/retrieval-assemble.test.ts
git commit -m "feat(retrieval): assembly with a per-sermon cap"
```

---

### Task 5: The pipeline

**Files:**
- Create: `src/lib/retrieval/pipeline.ts`
- Test: `__tests__/retrieval-pipeline.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 4 -- `sermonCandidates`, `rerankCandidates`, `assemble`, `finalK()`, `perSermonCap()`, `RetrievalResult`, `RerankAdapter`.
- Produces:
  - `interface RetrieveInput { query: string; churchId: string; queryEmbedding: number[]; sources?: Provenance[]; adapter?: RerankAdapter }`
  - `async function retrieve(input: RetrieveInput): Promise<RetrievalResult>`

`sources` defaults to `['sermon']` and exists now so the verse slice adds an argument rather than changing a signature. `reranked` on the result is what carries the cap decision: the cap applies when `reranked` is true, and `perSermonCap: Infinity` is passed when it is false.

- [ ] **Step 1: Write the failing test**

Mock `./candidates` and `./rerank`.

```ts
describe('retrieve', () => {
  it('gathers, reranks, then assembles, in that order', async () => {
    const calls: string[] = []
    /* candidates and rerank mocks push their names */
    await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(calls).toEqual(['candidates', 'rerank'])
  })

  it('passes the member question, not the embedding, to the reranker', async () => {
    await retrieve({ query: 'my wife will not speak to me', churchId: CHURCH, queryEmbedding: VEC })
    expect(rerankCandidates).toHaveBeenCalledWith(
      'my wife will not speak to me',
      expect.anything(),
      undefined
    )
  })

  it('applies the per-sermon cap when reranking ran', async () => {
    mockRerank({ reranked: true })
    const out = await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(out.reranked).toBe(true)
    expect(assemble).toHaveBeenCalledWith(expect.anything(), { finalK: 6, perSermonCap: 2 })
  })

  it('applies no cap when reranking did not run, so the stage-off path only widens the pool', async () => {
    mockRerank({ reranked: false })
    const out = await retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })
    expect(out.reranked).toBe(false)
    expect(assemble).toHaveBeenCalledWith(expect.anything(), { finalK: 6, perSermonCap: Infinity })
  })

  // Review Focus 5
  it('yields no hits when every candidate was screened away', async () => {
    mockCandidates([])
    await expect(retrieve({ query: 'q', churchId: CHURCH, queryEmbedding: VEC })).resolves.toEqual({
      hits: [],
      reranked: false,
    })
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/retrieval-pipeline.test.ts`
Expected: FAIL, cannot find module `src/lib/retrieval/pipeline`.

- [ ] **Step 3: Implement `retrieve` in `src/lib/retrieval/pipeline.ts`**

Gather for each requested source and concatenate, rerank the whole pool as one list, assemble. With no candidates, return `{ hits: [], reranked: false }` without calling the reranker.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest __tests__/retrieval-pipeline.test.ts` -- Expected: PASS
Run: `npm run test:unit` -- Expected: PASS, nothing else disturbed

- [ ] **Step 5: Commit**

```bash
git add src/lib/retrieval/pipeline.ts __tests__/retrieval-pipeline.test.ts
git commit -m "feat(retrieval): retrieve() composing gather, rerank and assemble"
```

---

### Task 6: Switch the chat route onto the pipeline

**Files:**
- Modify: `src/app/api/chatrestore/chat/route.ts` (step 3b, the `searchSermons` call inside the church-grounding `try`)
- Test: `__tests__/retrieval-route-grounding.integration.test.ts`

**Interfaces:**
- Consumes: Task 5's `retrieve`.
- Produces: nothing new.

The route stops importing `searchSermons` and calls `retrieve({ query: messageContent, churchId: churchIds[0], queryEmbedding })`, passing `result.hits` to `buildSermonGrounding` and to the `allowlistSources` and `sermonTextForTurn` lines exactly as before. The position after `guardChatRequest`, the surrounding `try/catch`, the `doctrinalGuidanceFor` call and the step ordering do not change.

- [ ] **Step 1: Write the failing test**

```ts
it('grounds a member answer from the pipeline, not from searchSermons directly', ...)
it('REGRESSION: retrieval still runs after the safety guard, so a crisis message is never answered from a sermon', ...)
it('answers without sermon grounding when the pipeline yields nothing', ...)
it('pushes exactly the passages the model was shown onto the citation allowlist', ...)
```

Assert on the route's behaviour with `@/lib/retrieval/pipeline` mocked, in the style of `__tests__/closed-conversation-guard.integration.test.ts`, which already mocks `@/lib/sermons/search` and `@/lib/sermons/grounding` and shows the module-mock shape this route needs.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/retrieval-route-grounding.integration.test.ts`
Expected: FAIL, the route still calls `searchSermons`.

- [ ] **Step 3: Make the swap in the route**

Replace the import and the one call. Nothing else in step 3b moves.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest __tests__/retrieval-route-grounding.integration.test.ts` -- Expected: PASS
Run: `npx jest __tests__/closed-conversation-guard.integration.test.ts` -- Expected: PASS, since its mock of `@/lib/sermons/search` may now be unused
Run: `npm run lint && npm run typecheck` -- Expected: clean

- [ ] **Step 5: Commit**

```bash
git add src/app/api/chatrestore/chat/route.ts __tests__/retrieval-route-grounding.integration.test.ts __tests__/closed-conversation-guard.integration.test.ts
git commit -m "feat(chat): ground sermon context through the retrieval pipeline"
```

---

### Task 7: Migrate the vector index to HNSW

**Files:**
- Create: `prisma/migrations/<timestamp>_sermon_chunks_hnsw/migration.sql`
- Modify: `__tests__/migration-pgvector-index.test.ts:84-99` (the "is always created as ivfflat" test)
- Test: the same file

**Interfaces:**
- Consumes: nothing. Separable from Tasks 1 to 6 and may land before or after them.
- Produces: nothing in code.

`__tests__/migration-pgvector-index.test.ts` currently asserts that *every* `CREATE INDEX "sermon_chunks_embedding_idx"` in the history is `USING ivfflat ... WITH (lists = 100)`. That assertion is what this task changes, and it must be narrowed rather than deleted: the invariants worth keeping are that the index is always cosine, that no migration leaves it dropped, and that the history ends with it present. Those three tests stay untouched.

Generate the migration with `npm run db:new-migration` so it follows the repository's naming, and remember that `prisma migrate diff` proposes a spurious drop of this index on every run -- any such drop outside this task's paired DROP/CREATE must be stripped by hand.

- [ ] **Step 1: Rewrite the method assertion as a failing test**

```ts
it('is always created with cosine distance, and now as HNSW', () => {
  const creating = migrations().filter(({ sql }) => CREATE.test(sql))
  expect(creating.map(({ name }) => name)).toContain('20260909000000_add_sermon_ingestion')

  // Every create, at any point in the history, uses the cosine opclass, so
  // stored and query vectors are always compared the same way.
  for (const { name, sql } of creating) {
    expect({ name, cosine: /vector_cosine_ops/.test(sql) }).toEqual({ name, cosine: true })
  }

  // The live index is the last one created, and it is HNSW: ivfflat at the
  // default probes = 1 scanned a single list of 100, which capped first-stage
  // recall and therefore capped reranking.
  const last = creating[creating.length - 1]
  expect(last.sql.replace(/\s+/g, ' ')).toContain(
    `USING hnsw ("embedding" vector_cosine_ops)`
  )
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/migration-pgvector-index.test.ts`
Expected: FAIL on the last assertion -- the newest create is still `ivfflat`.

- [ ] **Step 3: Write the migration**

A paired `DROP INDEX IF EXISTS` and `CREATE INDEX ... USING hnsw ("embedding" vector_cosine_ops)`, with a header comment in the style of `20260921140000_embedding_dim_384` explaining that the drop is deliberate and paired, and why HNSW replaces ivfflat.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest __tests__/migration-pgvector-index.test.ts` -- Expected: PASS, all four tests
Run: `npm run db:check` -- Expected: no unexpected drift

- [ ] **Step 5: Commit**

```bash
git add prisma/migrations __tests__/migration-pgvector-index.test.ts
git commit -m "perf(sermons): index embeddings with HNSW so first-stage recall is not capped at one list"
```

---

### Task 8: Document the deployment switch

**Files:**
- Modify: `docs/sermon-ingestion.md`
- Test: none. Documentation only, folded here rather than into Task 2 because it describes the finished system.

- [ ] **Step 1: Write the reranker section**

Record the seven optional variables from the spec's "Optional environment", that an unset `RERANK_BASE_URL` means the stage is off, that there is deliberately no vendor fallback and why (`SermonChunk` is `REGIONAL`), and that turning the stage on is the one-variable rollout. Note that the stage-off path still widens the pool and so can return more passages than before.

- [ ] **Step 2: Verify**

Run: `LC_ALL=C grep -n '[^ -~]' docs/sermon-ingestion.md`
Expected: no output, the file stays ASCII.

- [ ] **Step 3: Commit**

```bash
git add docs/sermon-ingestion.md
git commit -m "docs(sermons): how to turn the reranker on"
```

---

## Self-Review

**Spec coverage.** Module layout, candidate provenance and scores, pool/k/cap with env overrides, the TEI reranker, self-hosted-only with no vendor fallback, degradation on every failure, the route switch, the HNSW migration, and the deployment notes each map to a task. The spec's non-goals (verses, re-embedding, keyword leg, eval harness, `rag_backend/`) have no tasks, correctly. The three builder-check decisions are implemented as written: `assemble` returns `SermonHit[]` (Task 4), `retrieve()` takes a source set (Task 5), the cap applies only when reranking ran (Tasks 4 and 5).

**Type consistency.** `Candidate`, `RetrievalResult`, `Provenance`, `RerankAdapter`, `candidatePool()`, `finalK()`, `perSermonCap()`, `rerankTimeoutMs()`, `rerankBaseUrl()`, `sermonCandidates()`, `rerankCandidates()`, `assemble()`, `retrieve()` are each defined once and used under the same name and shape afterwards. `rerankCandidates` returns `{ candidates, reranked }` in Task 2 and is consumed as that shape in Task 5.

**Review Focus coverage.** 1 and 2 and 3 in Task 2, 4 in Task 4, 5 in Task 5.

**Proportion.** Eight tasks against a 339-line spec. The code blocks are test assertions and signatures; no implementation body appears except where a signature leaves the algorithm open, which is only the assembly walk and the validation order in `rerankCandidates`.

**One gap found and fixed while reviewing:** Task 7 originally only added a migration, which would have left `__tests__/migration-pgvector-index.test.ts` failing with no task owning the fix. The test change is now Step 1 of that task, written as the failing test, with the three invariants that must survive named explicitly.
