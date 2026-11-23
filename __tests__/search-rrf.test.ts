import {
  candidatesFor,
  CANDIDATE_MULTIPLIER,
  fuseRrf,
  MAX_CANDIDATES_PER_ARM,
  MAX_SEARCH_LIMIT,
  RRF_K,
  type SearchArm,
} from '@/lib/sermons/search'

/**
 * Reciprocal Rank Fusion, on its own.
 *
 * Worth testing apart from the database because the thing most likely to go
 * wrong here is arithmetic, and the integration tests cannot tell a correct
 * fusion from a plausible one -- both return passages from the right library
 * in some order.
 *
 * The property that matters: a passage both arms found should beat a passage
 * one arm found and the other did not, even when the second arm ranked it
 * lower. That is the whole reason for fusing on rank rather than adding the
 * arms' own scores, and it is what makes hybrid retrieval better than either
 * arm rather than a noisier version of the stronger one.
 */
function row(chunkId: string, similarity = 0.5) {
  return {
    chunkId,
    sermonId: `doc-${chunkId}`,
    sermonTitle: `Title ${chunkId}`,
    author: 'Pastor Test',
    ordinal: 0,
    content: `passage ${chunkId}`,
    similarity,
    storedFindings: [],
  }
}

function fused(vector: string[], keyword: string[]) {
  return fuseRrf([
    { arm: 'vector' as SearchArm, rows: vector.map((id) => row(id)) },
    { arm: 'keyword' as SearchArm, rows: keyword.map((id) => row(id)) },
  ])
}

describe('fuseRrf', () => {
  it('returns each passage once, however many arms found it', () => {
    const out = fused(['a', 'b'], ['b', 'c'])
    expect(out.map((r) => r.chunkId).sort()).toEqual(['a', 'b', 'c'])
  })

  it('records which arms found each passage, without repeating one', () => {
    const out = fused(['a', 'b'], ['b'])
    const b = out.find((r) => r.chunkId === 'b')
    const a = out.find((r) => r.chunkId === 'a')
    expect(b?.foundBy).toEqual(['vector', 'keyword'])
    expect(a?.foundBy).toEqual(['vector'])
  })

  // The point of the whole exercise. 'b' is third for the vector arm and third
  // for the keyword arm; 'a' is first for the vector arm and absent from the
  // keyword arm. Agreement wins.
  it('REGRESSION: a passage both arms found beats one only a single arm ranked first', () => {
    const out = fused(['a', 'x', 'b'], ['y', 'z', 'b'])
    expect(out[0].chunkId).toBe('b')
    expect(out[0].fusedScore).toBeCloseTo(1 / (RRF_K + 3) + 1 / (RRF_K + 3), 12)

    const a = out.find((r) => r.chunkId === 'a')
    expect(a?.fusedScore).toBeCloseTo(1 / (RRF_K + 1), 12)
    expect(out[0].fusedScore).toBeGreaterThan(a?.fusedScore as number)
  })

  // Cosine similarity runs about 0 to 1; ts_rank_cd has no upper bound. Adding
  // or averaging them would hand the ordering to whichever measure had the
  // wider range, and the ranking would then move with corpus size and document
  // length rather than relevance. So the arms' own numbers must not be read.
  it('REGRESSION: fuses on rank and ignores the arms own scores', () => {
    const modest = fuseRrf([
      { arm: 'vector', rows: [row('a', 0.51), row('b', 0.50)] },
      { arm: 'keyword', rows: [] },
    ])
    const lopsided = fuseRrf([
      { arm: 'vector', rows: [row('a', 0.99), row('b', 0.01)] },
      { arm: 'keyword', rows: [] },
    ])
    expect(modest.map((r) => r.chunkId)).toEqual(['a', 'b'])
    expect(lopsided.map((r) => r.chunkId)).toEqual(['a', 'b'])
    expect(lopsided.map((r) => r.fusedScore)).toEqual(modest.map((r) => r.fusedScore))
  })

  // Absence contributes nothing rather than subtracting something. One arm
  // finding what the other cannot is the reason to run two arms, so it must
  // not be a reason to suppress the result.
  it('REGRESSION: absence from an arm is not a penalty', () => {
    const bothArms = fused(['a'], ['a'])
    const oneArm = fused(['a'], [])
    expect(oneArm[0].fusedScore).toBeCloseTo(1 / (RRF_K + 1), 12)
    expect(bothArms[0].fusedScore).toBeCloseTo(2 / (RRF_K + 1), 12)
    expect(oneArm[0].fusedScore).toBeGreaterThan(0)
  })

  // Two passages with the same fused score would otherwise come back in
  // whatever order the arms happened to produce, so the same corpus and query
  // could answer differently twice.
  it('breaks ties on chunk id, so the same query gives the same order twice', () => {
    const forward = fuseRrf([
      { arm: 'vector', rows: [row('b'), row('a')] },
      { arm: 'keyword', rows: [row('a'), row('b')] },
    ])
    const reversed = fuseRrf([
      { arm: 'vector', rows: [row('a'), row('b')] },
      { arm: 'keyword', rows: [row('b'), row('a')] },
    ])
    // Each passage is rank 1 in one arm and rank 2 in the other, so the scores
    // are equal and only the tie-break decides.
    expect(forward.map((r) => r.chunkId)).toEqual(['a', 'b'])
    expect(reversed.map((r) => r.chunkId)).toEqual(['a', 'b'])
  })

  it('carries the arm row through unchanged apart from the added fields', () => {
    const out = fused(['a'], [])
    expect(out[0].sermonTitle).toBe('Title a')
    expect(out[0].content).toBe('passage a')
    expect(out[0].similarity).toBe(0.5)
    expect(out[0].storedFindings).toEqual([])
  })

  it('returns nothing when no arm found anything', () => {
    expect(fused([], [])).toEqual([])
  })

  // A smaller k sharpens the curve: rank within an arm starts to matter more
  // than agreement between arms. The default is 60 because the flatter curve
  // is the behaviour wanted, and this is what shows the constant is load
  // bearing rather than decorative.
  it('lets k decide how much rank matters against agreement', () => {
    const rows = [
      { arm: 'vector' as SearchArm, rows: [row('a'), row('x'), row('b')] },
      { arm: 'keyword' as SearchArm, rows: [row('y'), row('z'), row('b')] },
    ]
    expect(fuseRrf(rows, 60)[0].chunkId).toBe('b')
    expect(fuseRrf(rows, 0)[0].chunkId).toBe('a')
  })
})

/**
 * The two bounds on how wide an arm reads.
 *
 * Asserted here rather than through a query because both are about numbers,
 * and a query can only show their consequences. The multiplier has a test of
 * its consequence too (sermon-search.integration, "candidate width"); the
 * ceiling has none, because demonstrating it would mean seeding a library of
 * several hundred passages to watch a number not grow.
 */
describe('candidatesFor', () => {
  it('fetches more than it returns, so fusion has something to promote', () => {
    expect(candidatesFor(6)).toBe(6 * CANDIDATE_MULTIPLIER)
    expect(candidatesFor(1)).toBeGreaterThan(1)
  })

  // Without this, a caller asking for the maximum number of hits would have
  // each arm read MAX_SEARCH_LIMIT * CANDIDATE_MULTIPLIER passages of text --
  // several hundred, for one question, on every turn.
  it('REGRESSION: never reads more than the per-arm ceiling, whatever the limit', () => {
    expect(candidatesFor(MAX_SEARCH_LIMIT)).toBe(MAX_CANDIDATES_PER_ARM)
    expect(candidatesFor(5000)).toBe(MAX_CANDIDATES_PER_ARM)
    expect(MAX_CANDIDATES_PER_ARM).toBeLessThan(MAX_SEARCH_LIMIT * CANDIDATE_MULTIPLIER)
  })
})
