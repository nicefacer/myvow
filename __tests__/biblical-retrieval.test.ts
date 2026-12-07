import {
  clearBiblicalVectorCache,
  cosineSimilarity,
  keywordCategory,
  retrieveBiblicalContext,
  type KnowledgeArticle,
} from '@/lib/biblical-retrieval'

const at = new Date('2026-11-01T00:00:00Z')

function article(id: string, category: string, title: string): KnowledgeArticle {
  return { id, category, title, content: `${title} content`, reference: 'James 1:5', updatedAt: at }
}

const forgiveness = article('a1', 'INFIDELITY', 'Forgiveness after betrayal')
const silence = article('a2', 'WITHDRAWAL', 'When a spouse goes silent')
const pathway = article('p1', 'PATHWAY_DAY', 'Restore: Day 1')

// Toy vectors: a message about silence points along axis 1.
const vectors: Record<string, number[]> = {
  [forgiveness.title]: [1, 0, 0],
  [silence.title]: [0, 1, 0],
  [pathway.title]: [0, 1, 0],
}

function deps(articles: KnowledgeArticle[], embed?: jest.Mock) {
  return {
    loadArticles: jest.fn(async () => articles),
    embed:
      embed ??
      jest.fn(async (texts: string[]) => texts.map((t) => vectors[t.split('\n')[0]] ?? [0, 0, 1])),
  }
}

beforeEach(() => clearBiblicalVectorCache())

describe('retrieveBiblicalContext', () => {
  it('picks the article closest in meaning, with no shared keywords', async () => {
    // "He hasn't spoken to me in a week" contains none of the old keywords
    // and used to land in General Crisis.
    const r = await retrieveBiblicalContext("He hasn't spoken to me in a week", [0.1, 0.99, 0], deps([forgiveness, silence]))
    expect(r.method).toBe('embedding')
    if (r.method === 'embedding') {
      expect(r.article.id).toBe('a2')
      expect(r.category).toBe('WITHDRAWAL')
    }
  })

  it('never retrieves pathway modules by meaning', async () => {
    const d = deps([pathway, forgiveness])
    const r = await retrieveBiblicalContext('silence', [0, 1, 0], d)
    expect(r.method).toBe('keyword')
    if (r.method === 'keyword') expect(r.reason).toBe('below_threshold')
  })

  it('falls back to the keyword category below the similarity threshold', async () => {
    const r = await retrieveBiblicalContext('I think about divorce', [0, 0, 1], deps([forgiveness, silence]))
    expect(r).toMatchObject({ method: 'keyword', category: 'Separation', reason: 'below_threshold' })
  })

  it('falls back without a query embedding, and does not touch the database', async () => {
    const d = deps([forgiveness])
    const r = await retrieveBiblicalContext('he cheated', null, d)
    expect(r).toMatchObject({ method: 'keyword', category: 'Betrayal', reason: 'no_query_embedding' })
    expect(d.loadArticles).not.toHaveBeenCalled()
  })

  it('falls back with an empty knowledge base', async () => {
    const r = await retrieveBiblicalContext('hello', [1, 0, 0], deps([]))
    expect(r).toMatchObject({ method: 'keyword', category: 'General Crisis', reason: 'no_articles' })
  })

  it('never throws when embedding fails', async () => {
    const failing = jest.fn(async () => {
      throw new Error('TEI down')
    })
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const r = await retrieveBiblicalContext('hello', [1, 0, 0], deps([forgiveness], failing))
    expect(r).toMatchObject({ method: 'keyword', reason: 'embedding_failed' })
  })

  it('embeds each unchanged article once, and re-embeds an edited one', async () => {
    const embed = jest.fn(async (texts: string[]) => texts.map(() => [1, 0, 0]))
    await retrieveBiblicalContext('x', [1, 0, 0], deps([forgiveness], embed))
    await retrieveBiblicalContext('x', [1, 0, 0], deps([forgiveness], embed))
    expect(embed).toHaveBeenCalledTimes(1)
    const edited = { ...forgiveness, updatedAt: new Date('2026-11-02T00:00:00Z') }
    await retrieveBiblicalContext('x', [1, 0, 0], deps([edited], embed))
    expect(embed).toHaveBeenCalledTimes(2)
  })
})

describe('helpers', () => {
  it('keeps the previous keyword routing as the fallback', () => {
    expect(keywordCategory('he is having an AFFAIR')).toBe('Betrayal')
    expect(keywordCategory('we separated')).toBe('Separation')
    expect(keywordCategory('he ignores me')).toBe('Withdrawal')
    expect(keywordCategory('I am lost')).toBe('General Crisis')
  })

  it('cosine similarity rejects mismatched widths', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1)
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBe(-1)
  })
})
