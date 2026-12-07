import { prisma } from '@/lib/prisma'
import {
  PATHWAY_CATEGORY,
  MAX_ARTICLES,
  retrieveBiblicalContext,
  type BiblicalRetrieval,
  type KnowledgeArticle,
} from '@/lib/biblical-retrieval'
import { sermonAiAdapter } from '@/lib/sermons/ai'


export interface BiblicalContext {
  principle: string
  scripture: string
  context: string
  application: string
  safetyLimitation?: string | null
}

/**
 * Map the general KnowledgeBaseArticle shape onto BiblicalContext:
 * title -> principle, reference -> scripture, content -> context.
 * application/safetyLimitation aren't first-class columns; empty defaults keep the caller safe.
 */
export function articleToContext(article: {
  title: string
  reference: string | null
  content: string | null
}): BiblicalContext {
  return {
    principle: article.title,
    scripture: article.reference || '',
    context: article.content || '',
    application: '',
    safetyLimitation: null,
  }
}

/**
 * Retrieves pre-approved biblical intelligence for a given crisis category.
 * If none exists, falls back to a general baseline to prevent hallucination.
 */
export async function getBiblicalContext(category: string): Promise<BiblicalContext> {
  const article = await prisma.knowledgeBaseArticle.findFirst({
    where: {
      category: {
        equals: category,
        mode: 'insensitive' // Ensure case-insensitive match
      },
      isActive: true
    },
    orderBy: {
      createdAt: 'desc'
    }
  })

  if (article) return articleToContext(article)

  // Baseline fallback if database is empty or category not found
  return {
    principle: "God's Grace and Wisdom in Crisis",
    scripture: "James 1:5 - 'If any of you lacks wisdom, you should ask God, who gives generously to all without finding fault, and it will be given to you.'",
    context: "God promises to guide us when we ask for His wisdom during times of deep confusion and pain.",
    application: "Seek God's guidance before taking sudden or impulsive actions. Pause, pray, and seek wise counsel.",
    safetyLimitation: "Do not remain in immediate danger. God values your safety."
  }
}

/**
 * Generates the prompt context and returns the structured source alongside it.
 *
 * The route needs both: the string goes into the system prompt, and the
 * structured half seeds the citation allowlist. Returning them together means
 * the allowlist can never drift from what was actually injected -- if they
 * came from two calls, a change to one would silently not reach the other.
 *
 * The context is fenced with explicit delimiters, matching
 * buildSermonGrounding. Writes to KnowledgeBaseArticle are admin-only today,
 * so this is hardening rather than a live hole, but an unfenced interpolation
 * of database text into a system prompt is a shape worth not having.
 */
export async function buildBiblicalContextBlock(
  category: string
): Promise<{ prompt: string; source: { reference: string | null; body: string | null } }> {
  return formatBiblicalContextBlock(await getBiblicalContext(category))
}

/** The fenced prompt block and its allowlist source, for one context. */
export function formatBiblicalContextBlock(
  context: BiblicalContext
): { prompt: string; source: { reference: string | null; body: string | null } } {
  const prompt = `
[APPROVED BIBLICAL CONTEXT — BEGIN]
Use only the principles and scripture below. Do not introduce scripture from
outside this block. If it does not address the question, answer pastorally
without citing scripture rather than reaching for a verse.

- Principle: ${context.principle}
- Scripture: ${context.scripture}
- Context: ${context.context}
- Application: ${context.application}
${context.safetyLimitation ? `- Safety Limitation: ${context.safetyLimitation}` : ''}
[APPROVED BIBLICAL CONTEXT — END]
  `.trim()

  return {
    prompt,
    source: { reference: context.scripture || null, body: context.context || null },
  }
}

/** Active, non-pathway knowledge base articles, the semantic retrieval corpus. */
async function loadRetrievableArticles(): Promise<KnowledgeArticle[]> {
  return prisma.knowledgeBaseArticle.findMany({
    where: { isActive: true, NOT: { category: { equals: PATHWAY_CATEGORY, mode: 'insensitive' } } },
    select: { id: true, category: true, title: true, content: true, reference: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
    take: MAX_ARTICLES,
  })
}

/**
 * The biblical context block for a message, chosen by meaning.
 *
 * Embedding search over the knowledge base when a query vector is supplied;
 * the keyword category lookup otherwise, or when nothing is similar enough.
 * Returns the retrieval decision too, so the route can log which path ran.
 */
export async function buildBiblicalContextBlockForMessage(
  message: string,
  queryEmbedding: number[] | null
): Promise<{
  prompt: string
  source: { reference: string | null; body: string | null }
  retrieval: BiblicalRetrieval
}> {
  const retrieval = await retrieveBiblicalContext(message, queryEmbedding, {
    loadArticles: loadRetrievableArticles,
    embed: (texts) => sermonAiAdapter.embed(texts),
  })
  const block =
    retrieval.method === 'embedding'
      ? formatBiblicalContextBlock(articleToContext(retrieval.article))
      : await buildBiblicalContextBlock(retrieval.category)
  return { ...block, retrieval }
}
