import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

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
 * Generates an orchestrator prompt context string using the approved biblical data.
 */
export async function buildBiblicalPromptInjection(category: string): Promise<string> {
  const context = await getBiblicalContext(category)
  
  return `
[APPROVED BIBLICAL CONTEXT]
You must strictly use the following biblical principles and scriptures for your response. Do not invent or misapply other scriptures outside of this approved context.

- Principle: ${context.principle}
- Scripture: ${context.scripture}
- Context: ${context.context}
- Application: ${context.application}
${context.safetyLimitation ? `- Safety Limitation: ${context.safetyLimitation}` : ''}
[END APPROVED BIBLICAL CONTEXT]
  `.trim()
}
