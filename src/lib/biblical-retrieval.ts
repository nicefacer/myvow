/**
 * Semantic retrieval of the approved biblical context for a ChatRestore turn.
 *
 * This replaces the keyword categoriser that used to sit in the chat route
 * ("cheat" -> Betrayal, "divorce" -> Separation, ...). That matcher sent most
 * messages to "General Crisis" -- anything that did not use one of a handful
 * of words -- and it depended on article categories being spelled exactly the
 * way the route spelled them.
 *
 * Now the member's message and every active KnowledgeBaseArticle (except the
 * PATHWAY_DAY modules, which are injected by pathway position, not by meaning)
 * are embedded with the same self-hosted model the sermon pipeline uses, and
 * the closest article wins if it is close enough. An admin adds coverage by
 * adding an article; no category name has to match anything in code.
 *
 * The keyword matcher stays, as the fallback for when embedding is
 * unavailable, the knowledge base has no articles, or nothing is similar
 * enough. A member in distress always gets an answer.
 *
 * Nothing here changes what the model may cite. The chosen article goes
 * through the same buildBiblicalContextBlock fence and the same corpus-checked
 * allowlist as before.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** Modules injected by pathway day, never retrieved by meaning. */
export const PATHWAY_CATEGORY = 'PATHWAY_DAY'

/** The category the keyword fallback uses when nothing matches. */
export const DEFAULT_CATEGORY = 'General Crisis'

/** Upper bound on articles considered per turn; the knowledge base is admin-curated and small. */
export const MAX_ARTICLES = 500

function floatEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n > -1 && n < 1 ? n : fallback
}

/**
 * Cosine similarity an article must reach to be used. Below it, the keyword
 * fallback decides. Tune with BIBLICAL_MATCH_MIN_SIMILARITY after looking at
 * real scores in the `[chat] biblical retrieval` log line; bge-small-en-v1.5
 * scores related passages well above unrelated ones but rarely near 0.
 */
export const MIN_SIMILARITY = floatEnv('BIBLICAL_MATCH_MIN_SIMILARITY', 0.6)

export interface KnowledgeArticle {
  id: string
  category: string
  title: string
  content: string
  reference: string | null
  updatedAt: Date
}

export interface BiblicalRetrievalDeps {
  /** Active, non-pathway articles. */
  loadArticles(): Promise<KnowledgeArticle[]>
  /** Same contract as SermonAiAdapter.embed: one vector per input, in order. */
  embed(texts: string[]): Promise<number[][]>
}

export type BiblicalRetrieval =
  | { method: 'embedding'; category: string; article: KnowledgeArticle; similarity: number }
  | {
      method: 'keyword'
      category: string
      /** Why the semantic path did not decide. */
      reason: 'no_query_embedding' | 'no_articles' | 'below_threshold' | 'embedding_failed'
      bestSimilarity: number | null
    }

/**
 * The previous categoriser, unchanged, kept as the fallback.
 */
export function keywordCategory(message: string): string {
  const lower = message.toLowerCase()
  if (lower.includes('cheat') || lower.includes('affair') || lower.includes('another woman')) {
    return 'Betrayal'
  }
  if (lower.includes('divorce') || lower.includes('separat')) return 'Separation'
  if (lower.includes('withdraw') || lower.includes('ignore')) return 'Withdrawal'
  return DEFAULT_CATEGORY
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return -1
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (na === 0 || nb === 0) return -1
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

/** What gets embedded for an article: the parts that say what it is about. */
export function articleText(a: KnowledgeArticle): string {
  return [a.title, a.category, a.reference ?? '', a.content].filter(Boolean).join('\n').slice(0, 4000)
}

/**
 * Article vectors, keyed by id and last edit, so an edited article is
 * re-embedded and an unchanged one is embedded once per server process.
 */
const vectorCache = new Map<string, number[]>()

function cacheKey(a: KnowledgeArticle): string {
  return `${a.id}:${a.updatedAt.getTime()}`
}

/** For tests. */
export function clearBiblicalVectorCache(): void {
  vectorCache.clear()
}

async function articleVectors(
  articles: KnowledgeArticle[],
  embed: BiblicalRetrievalDeps['embed']
): Promise<number[][]> {
  const missing = articles.filter((a) => !vectorCache.has(cacheKey(a)))
  if (missing.length > 0) {
    const vectors = await embed(missing.map(articleText))
    if (vectors.length !== missing.length) {
      throw new Error(`Embedded ${vectors.length} of ${missing.length} articles.`)
    }
    missing.forEach((a, i) => vectorCache.set(cacheKey(a), vectors[i]))
  }
  return articles.map((a) => vectorCache.get(cacheKey(a)) as number[])
}

/**
 * Choose the biblical context for a message.
 *
 * `queryEmbedding` is the member's message, embedded once by the route and
 * shared with sermon search. Pass null when it could not or should not be
 * computed; the keyword fallback then decides. Never throws.
 */
export async function retrieveBiblicalContext(
  message: string,
  queryEmbedding: number[] | null,
  deps: BiblicalRetrievalDeps,
  minSimilarity: number = MIN_SIMILARITY
): Promise<BiblicalRetrieval> {
  const fallback = (
    reason: Extract<BiblicalRetrieval, { method: 'keyword' }>['reason'],
    bestSimilarity: number | null = null
  ): BiblicalRetrieval => ({ method: 'keyword', category: keywordCategory(message), reason, bestSimilarity })

  if (!queryEmbedding || queryEmbedding.length === 0) return fallback('no_query_embedding')

  try {
    const articles = (await deps.loadArticles())
      .filter((a) => a.category.toUpperCase() !== PATHWAY_CATEGORY && a.content.trim().length > 0)
      .slice(0, MAX_ARTICLES)
    if (articles.length === 0) return fallback('no_articles')

    const vectors = await articleVectors(articles, deps.embed)
    let best = -1
    let bestIndex = -1
    vectors.forEach((v, i) => {
      const s = cosineSimilarity(queryEmbedding, v)
      if (s > best) {
        best = s
        bestIndex = i
      }
    })

    if (bestIndex < 0 || best < minSimilarity) return fallback('below_threshold', bestIndex < 0 ? null : best)
    const article = articles[bestIndex]
    return { method: 'embedding', category: article.category, article, similarity: best }
  } catch (err) {
    console.error('[biblical-retrieval] semantic retrieval failed', err)
    return fallback('embedding_failed')
  }
}
