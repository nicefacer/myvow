import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, parseBody } from '@/lib/course-builder/http'
import { authorizeBlogAi, consumeBlogAiQuota, sanitizePrompt } from '@/lib/blog-ai/guard'
import { hasTogetherKey } from '@/lib/ai/together'
import { BLOG_ARTICLE_TYPES, BLOG_WORDS_MAX, BLOG_WORDS_MIN, writeBlogArticle } from '@/lib/ai/agents'

export const dynamic = 'force-dynamic'

const schema = z.object({
  topic: z.string().trim().min(3).max(1000),
  articleType: z.enum(BLOG_ARTICLE_TYPES),
  wordCountTarget: z.number().int().min(BLOG_WORDS_MIN).max(BLOG_WORDS_MAX),
})

/**
 * POST /api/blog/ai/write -- paid (ai_content), quota-limited article draft.
 * The result is a draft the author edits; blog moderation is unchanged.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const guard = await authorizeBlogAi()
    if ('denied' in guard) return guard.denied
    const input = await parseBody(req, schema)
    // Cheap checks first: a 503 or an empty topic must not spend quota.
    if (!hasTogetherKey()) return NextResponse.json({ error: 'AI is not available' }, { status: 503 })
    const topic = sanitizePrompt(input.topic, 500)
    if (!topic) return NextResponse.json({ error: 'Enter a topic.' }, { status: 400 })
    consumeBlogAiQuota(guard.actor, 'write')

    const draft = await writeBlogArticle({
      topic,
      articleType: input.articleType,
      wordCountTarget: input.wordCountTarget,
    })
    if (!draft.title && !draft.content) {
      return NextResponse.json({ error: 'AI is not available' }, { status: 503 })
    }
    return NextResponse.json({ title: draft.title, content: draft.content })
  })
}
