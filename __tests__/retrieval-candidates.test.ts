import { searchSermons, type SermonHit } from '@/lib/sermons/search'
import { sermonCandidates } from '@/lib/retrieval/candidates'
import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'

// Only searchSermons is replaced. The real constants (MAX_SEARCH_LIMIT) must
// survive, because candidatePool() clamps against them.
jest.mock('@/lib/sermons/search', () => ({
  ...jest.requireActual('@/lib/sermons/search'),
  searchSermons: jest.fn(),
}))

const CHURCH = 'church-a'
const VEC: number[] = new Array(EMBEDDING_DIMENSIONS).fill(0)

const hit: SermonHit = {
  sermonId: 'sermon-1',
  sermonTitle: 'Faithfulness in the Wilderness',
  preacher: 'A. Preacher',
  ordinal: 3,
  content: 'placeholder',
  similarity: 0.5,
}

function mockHits(hits: SermonHit[]) {
  ;(searchSermons as jest.Mock).mockResolvedValue(hits)
}

describe('sermonCandidates', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockHits([])
  })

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
    // Scores are deliberately out of order and the texts are not alphabetical,
    // so a stage that sorts by score or by text would fail this test.
    mockHits([
      { ...hit, content: 'b', similarity: 0.4 },
      { ...hit, content: 'a', similarity: 0.9 },
    ])
    const out = await sermonCandidates({ churchId: CHURCH, queryEmbedding: VEC })
    expect(out.map((c) => c.text)).toEqual(['b', 'a'])
  })

  it('returns an empty list for a church with nothing ingested', async () => {
    mockHits([])
    await expect(sermonCandidates({ churchId: CHURCH, queryEmbedding: VEC })).resolves.toEqual([])
  })
})
