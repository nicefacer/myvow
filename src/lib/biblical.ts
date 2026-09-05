import { prisma } from '@/lib/prisma'


export interface BiblicalContext {
  principle: string
  scripture: string
  context: string
  application: string
  safetyLimitation?: string | null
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

  if (article) {
    // Map the general KnowledgeBaseArticle shape onto BiblicalContext:
    // title -> principle, reference -> scripture, content -> context.
    // application/safetyLimitation aren't first-class columns; empty defaults keep the caller safe.
    return {
      principle: article.title,
      scripture: article.reference || '',
      context: article.content || '',
      application: '',
      safetyLimitation: null,
    }
  }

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
  const context = await getBiblicalContext(category)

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

/** Back-compat wrapper for callers that only need the prompt string. */
export async function buildBiblicalPromptInjection(category: string): Promise<string> {
  return (await buildBiblicalContextBlock(category)).prompt
}
