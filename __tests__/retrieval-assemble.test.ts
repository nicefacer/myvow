import type { SermonHit } from '@/lib/sermons/search'
import type { Candidate } from '@/lib/retrieval/types'
import { assemble } from '@/lib/retrieval/assemble'

// Fixtures. A hit's sermonId defaults to its content, so each cands() passage
// is its own sermon. fromSermons() sets sermonId to the given letter, so the
// per-sermon cap has something to bite on.
function hitFor(content: string, sermonId: string = content): SermonHit {
  return {
    sermonId,
    sermonTitle: `Title ${sermonId}`,
    preacher: 'A. Preacher',
    ordinal: 1,
    content,
    similarity: 0.5,
  }
}

function candFor(content: string, sermonId: string): Candidate {
  return {
    text: content,
    provenance: 'sermon',
    firstStageScore: 0.5,
    rerankScore: null,
    hit: hitFor(content, sermonId),
  }
}

function cands(n: number): Candidate[] {
  return Array.from({ length: n }, (_, i) => candFor(`c${i}`, `c${i}`))
}

function fromSermons(sermons: string[]): Candidate[] {
  return sermons.map((s, i) => candFor(`${s}${i}`, s))
}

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
    expect(assemble(cands(10), { finalK: 6, perSermonCap: 99 })).toHaveLength(6)
  })

  it('keeps the order given, not sorted by sermon or text', () => {
    // C, A, B is neither alphabetical nor reverse-alphabetical, so only a
    // pass-through of the input order returns it unchanged.
    const out = assemble(fromSermons(['C', 'A', 'B']), { finalK: 3, perSermonCap: 2 })
    expect(out.map((h) => h.sermonId)).toEqual(['C', 'A', 'B'])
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
