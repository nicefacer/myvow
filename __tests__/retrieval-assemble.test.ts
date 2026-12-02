import type { SermonHit } from '@/lib/sermons/search'
import type { Candidate } from '@/lib/retrieval/types'
import { assemble } from '@/lib/retrieval/assemble'

// Fixture values are deliberately non-monotonic. Passage i takes SCORES[i] for
// its firstStageScore, rerankScore and hit.similarity, and ORDINALS[i] for its
// hit.ordinal. No sort in either direction on any of those fields reproduces the
// input order, so an order-changing implementation cannot pass by coincidence.
const SCORES = [0.4, 0.9, 0.6, 0.2, 0.8, 0.3, 0.7, 0.1, 0.5, 0.95]
const ORDINALS = [3, 9, 6, 2, 8, 1, 7, 4, 5, 10]

function hitFor(content: string, sermonId: string, i: number): SermonHit {
  return {
    sermonId,
    sermonTitle: `Title ${sermonId}`,
    preacher: 'A. Preacher',
    ordinal: ORDINALS[i],
    content,
    similarity: SCORES[i],
  }
}

function candFor(content: string, sermonId: string, i: number): Candidate {
  return {
    text: content,
    provenance: 'sermon',
    firstStageScore: SCORES[i],
    rerankScore: SCORES[i],
    hit: hitFor(content, sermonId, i),
  }
}

// Each passage is its own sermon. The names are not in alphabetical order, so a
// sort by sermon, text or title cannot reproduce the input order by accident.
const NAMES = ['d', 'b', 'j', 'a', 'h', 'f', 'c', 'i', 'e', 'g']
function cands(n: number): Candidate[] {
  return Array.from({ length: n }, (_, i) => candFor(NAMES[i], NAMES[i], i))
}

// Passage i is named `${sermon}${i}` and belongs to the given sermon.
function fromSermons(sermons: string[]): Candidate[] {
  return sermons.map((s, i) => candFor(`${s}${i}`, s, i))
}

const contents = (hits: SermonHit[]) => hits.map((h) => h.content)

const ORIGINAL_ENV = process.env

describe('assemble', () => {
  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV }
    delete process.env.RETRIEVAL_FINAL_K
    delete process.env.RETRIEVAL_PER_SERMON_CAP
  })

  afterEach(() => {
    process.env = ORIGINAL_ENV
  })

  it('takes the first k in the order given', () => {
    const out = assemble(cands(10), { finalK: 6, perSermonCap: 99 })
    expect(contents(out)).toEqual(NAMES.slice(0, 6))
  })

  it('keeps the order given, not sorted by sermon, text, score or ordinal', () => {
    // Passages C0, A1, B2: scores 0.4, 0.9, 0.6; ordinals 3, 9, 6. Every sort
    // direction on sermonId, content, title, score, rerank score or ordinal
    // reorders them.
    const out = assemble(fromSermons(['C', 'A', 'B']), { finalK: 3, perSermonCap: 2 })
    expect(contents(out)).toEqual(['C0', 'A1', 'B2'])
  })

  it('unwraps to SermonHit, dropping the candidate envelope', () => {
    const [out] = assemble(cands(1))
    expect(out).toEqual(hitFor(NAMES[0], NAMES[0], 0))
    expect(out).not.toHaveProperty('provenance')
    expect(out).not.toHaveProperty('rerankScore')
  })

  it('allows no more than the cap from one sermon while others can fill, keeping the first of them', () => {
    // A0, A1, A2, A3, then B4. k is 3, so cap-after-slice sees only A0-A2 and
    // returns [A0, A1]. No-cap returns [A0, A1, A2]. Keeping the last two A
    // passages returns [A2, A3, B4].
    const out = assemble(fromSermons(['A', 'A', 'A', 'A', 'B']), { finalK: 3, perSermonCap: 2 })
    expect(contents(out)).toEqual(['A0', 'A1', 'B4'])
  })

  it('prefers diversity: capped extras follow every other sermon allowance', () => {
    // A0 A1 A2 B3 A4 C5 B6 D7. k 6, cap 2. First pass takes A0 A1 B3 C5 B6 D7
    // (A2 and A4 skipped), reaching 6, so the capped extras never appear. A
    // plain input-order walk or a no-cap take would include A2.
    const first = assemble(fromSermons(['A', 'A', 'A', 'B', 'A', 'C', 'B', 'D']), {
      finalK: 6,
      perSermonCap: 2,
    })
    expect(contents(first)).toEqual(['A0', 'A1', 'B3', 'C5', 'B6', 'D7'])

    // k 7: the first pass yields the same six, and only then is one skipped A
    // passage taken, the earliest in input order (A2), not A4.
    const filled = assemble(fromSermons(['A', 'A', 'A', 'B', 'A', 'C', 'B', 'D']), {
      finalK: 7,
      perSermonCap: 2,
    })
    expect(contents(filled)).toEqual(['A0', 'A1', 'B3', 'C5', 'B6', 'D7', 'A2'])
  })

  it('back-fills skipped passages in input order, not by score', () => {
    // Skipped A passages are A2 (score 0.6), A3 (0.2), A4 (0.8). Input order
    // is A2, A3, A4; descending score would give A4 first, ascending A3.
    const out = assemble(fromSermons(['A', 'A', 'A', 'A', 'A']), { finalK: 4, perSermonCap: 2 })
    expect(contents(out)).toEqual(['A0', 'A1', 'A2', 'A3'])
  })

  it('skips past a capped sermon to reach a later one', () => {
    const out = assemble(fromSermons(['A', 'A', 'A', 'B', 'C']), { finalK: 3, perSermonCap: 2 })
    expect(contents(out)).toEqual(['A0', 'A1', 'B3'])
  })

  // Review Focus 4
  it('returns fewer than k when fewer candidates exist', () => {
    expect(contents(assemble(cands(2), { finalK: 6 }))).toEqual(NAMES.slice(0, 2))
  })

  it('returns nothing for no candidates', () => {
    expect(assemble([])).toEqual([])
  })

  it('exceeds the cap to reach k when no other sermon can fill', () => {
    const out = assemble(fromSermons(['A', 'A', 'A', 'A']), { finalK: 4, perSermonCap: 2 })
    expect(contents(out)).toEqual(['A0', 'A1', 'A2', 'A3'])
  })

  it('does not starve a one-sermon corpus: finalK 6 with cap 2 yields 6, not 2', () => {
    const out = assemble(fromSermons(['A', 'A', 'A', 'A', 'A', 'A', 'A', 'A']), {
      finalK: 6,
      perSermonCap: 2,
    })
    expect(contents(out)).toEqual(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'])
  })

  it('never exceeds finalK when back-filling', () => {
    const out = assemble(fromSermons(['A', 'A', 'A', 'A', 'A', 'A']), { finalK: 3, perSermonCap: 1 })
    expect(contents(out)).toEqual(['A0', 'A1', 'A2'])
  })

  it('applies no cap when the cap is Infinity', () => {
    const out = assemble(fromSermons(['A', 'A', 'A']), { finalK: 6, perSermonCap: Infinity })
    expect(contents(out)).toEqual(['A0', 'A1', 'A2'])
  })

  it('defaults to finalK 6 when no k is given', () => {
    expect(contents(assemble(cands(10)))).toEqual(NAMES.slice(0, 6))
  })

  it('defaults to a per-sermon cap of 2 when no cap is given', () => {
    expect(contents(assemble(fromSermons(['A', 'A', 'A', 'B'])))).toEqual(['A0', 'A1', 'B3', 'A2'])
  })
})
