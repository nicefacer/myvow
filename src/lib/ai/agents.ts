/**
 * The one place feature code calls into the model.
 *
 * Every AI/model call in the app goes through a function exported here --
 * never straight at togetherClient()/restoreModel() from feature code. This
 * is the swap point for the owner's future self-hosted MyVow Llama models:
 * when that lands, only src/lib/ai/together.ts's base URL changes, and every
 * function below keeps its signature. No paid-provider assumptions belong in
 * feature code; they belong here, once.
 *
 * Every function degrades gracefully when TOGETHER_API_KEY is absent
 * (hasTogetherKey()) -- it returns a safe default rather than throwing, so a
 * feature never breaks because a model call could not be made. This mirrors
 * the fallback pattern in src/lib/covenant-plan.ts (personalizeDays()).
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { togetherClient, hasTogetherKey } from '@/lib/ai/together'
import { togetherModelFor, RESTORE_8B } from '@/lib/ai/models'
import { prisma } from '@/lib/prisma'

export type ModerationResult = {
  flagged: boolean
  reason?: string
}

/**
 * Screens a testimonial's title/body for off-policy or unsafe content before
 * an admin reviews it.
 *
 * Advisory only: it never blocks submission and never auto-approves or
 * auto-rejects. Every testimonial still goes to PENDING and a human admin
 * makes the final call; this only gives them a head start. On any error, or
 * when no model key is configured, returns `{ flagged: false }` so
 * submission is never blocked by the AI layer being unavailable.
 */
export async function moderateTestimonial(input: {
  title?: string | null
  body: string
}): Promise<ModerationResult> {
  if (!hasTogetherKey()) return { flagged: false }

  try {
    const client = togetherClient()
    const completion = await client.chat.completions.create({
      model: togetherModelFor(RESTORE_8B),
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You screen user-submitted testimonials for a Christian marriage-restoration ministry ' +
            "before an admin reviews them. Flag content that is abusive, sexually explicit, promotes " +
            "self-harm, names or defames a third party without consent, or is spam/off-topic. Do not " +
            "flag ordinary hard content -- infidelity, divorce, grief, addiction -- that is the point " +
            'of the wall. Reply with one JSON object: {"flagged": boolean, "reason": string | null}.',
        },
        {
          role: 'user',
          content: JSON.stringify({ title: input.title ?? null, body: input.body.slice(0, 4000) }),
        },
      ],
    })

    const raw = completion.choices[0]?.message?.content
    if (!raw) return { flagged: false }

    const parsed = JSON.parse(raw) as { flagged?: boolean; reason?: string | null }
    return { flagged: Boolean(parsed.flagged), reason: parsed.reason ?? undefined }
  } catch (err) {
    console.error('[ai/agents] moderateTestimonial failed, defaulting to unflagged', err)
    return { flagged: false }
  }
}

/**
 * Ranks PUBLISHED, in-stock products for a shopper from their own recent
 * signals (journal entries, community posts). Returns product ids, most
 * relevant first, or an empty array on any error, missing key, or absent
 * signals -- the caller (RecommendedForYou) falls back to featured/newest in
 * that case, the same hasTogetherKey fallback pattern as covenant-plan.ts.
 *
 * Reads only the user's own content (a self-read, not a reveal) and never
 * reads User PII directly -- no identity fields are used or needed here.
 */
export async function getProductRecommendations(
  userId: string | null | undefined,
  opts: { limit?: number } = {}
): Promise<string[]> {
  if (!userId || !hasTogetherKey()) return []
  const limit = opts.limit ?? 4

  try {
    const catalogue = await prisma.product.findMany({
      where: { status: 'PUBLISHED', inventory: { gt: 0 } },
      select: { id: true, name: true, category: true, tags: true },
      take: 60,
    })
    if (catalogue.length === 0) return []

    const [journals, posts] = await Promise.all([
      prisma.journalEntry
        .findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 5, select: { content: true } })
        .catch(() => []),
      prisma.covenantCommunityPost
        .findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 5, select: { content: true } })
        .catch(() => []),
    ])

    const signalText = [...journals.map((j) => j.content), ...posts.map((p) => p.content)]
      .join('\n')
      .trim()
      .slice(0, 3000)
    // No signal to rank on -- let the caller fall back rather than ask the
    // model to guess from nothing.
    if (!signalText) return []

    const client = togetherClient()
    const completion = await client.chat.completions.create({
      model: togetherModelFor(RESTORE_8B),
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You recommend products from a Christian marriage-restoration ministry\'s shop to a ' +
            'member, based only on the topics in their recent journal/community writing (never quote ' +
            `or repeat that writing back). Pick up to ${limit} product ids from the given catalogue that ` +
            'would genuinely help or encourage them. Reply with one JSON object: {"productIds": string[]}.',
        },
        {
          role: 'user',
          content: JSON.stringify({ signals: signalText, catalogue }),
        },
      ],
    })

    const raw = completion.choices[0]?.message?.content
    if (!raw) return []
    const parsed = JSON.parse(raw) as { productIds?: unknown }
    if (!Array.isArray(parsed.productIds)) return []

    const validIds = new Set(catalogue.map((p) => p.id))
    return parsed.productIds.filter((id): id is string => typeof id === 'string' && validIds.has(id)).slice(0, limit)
  } catch (err) {
    console.error('[ai/agents] getProductRecommendations failed, caller will fall back', err)
    return []
  }
}

/**
 * Screens a "promote my event/program" inquiry the same way
 * moderateTestimonial screens a testimony: advisory only, never blocks
 * submission. MyVow only promotes marriage/Christian/business-relevant
 * listings; this flags anything that reads as off-policy for the admin who
 * reviews every PromotionRequest before it goes live.
 */
export async function moderatePromotionRequest(input: {
  title: string
  details: string
}): Promise<ModerationResult> {
  if (!hasTogetherKey()) return { flagged: false }

  try {
    const client = togetherClient()
    const completion = await client.chat.completions.create({
      model: togetherModelFor(RESTORE_8B),
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You screen "promote my event/program" submissions to a Christian marriage-restoration ' +
            'ministry\'s public directory, before an admin reviews them. MyVow only promotes ' +
            'marriage/family, Christian ministry, or small-business listings relevant to its community. ' +
            'Flag anything off-topic, abusive, a scam, or unrelated to those categories. Reply with one ' +
            'JSON object: {"flagged": boolean, "reason": string | null}.',
        },
        {
          role: 'user',
          content: JSON.stringify({ title: input.title, details: input.details.slice(0, 4000) }),
        },
      ],
    })

    const raw = completion.choices[0]?.message?.content
    if (!raw) return { flagged: false }
    const parsed = JSON.parse(raw) as { flagged?: boolean; reason?: string | null }
    return { flagged: Boolean(parsed.flagged), reason: parsed.reason ?? undefined }
  } catch (err) {
    console.error('[ai/agents] moderatePromotionRequest failed, defaulting to unflagged', err)
    return { flagged: false }
  }
}

export type CommunityModerationResult = {
  /** Maps straight onto the post/comment's moderationStatus column. */
  status: 'APPROVED' | 'PENDING' | 'REJECTED'
  reason?: string
}

/**
 * The Village / Group post-and-comment moderator: "only marriage/home-
 * building, Christian, educative, wholesome content" (Slice 4 spec). Unlike
 * moderateTestimonial/moderatePromotionRequest, this one CAN auto-remove --
 * REJECTED means the content never reaches the feed, no admin step in
 * between, because this is explicitly not a social network and off-policy
 * content should not sit visible while waiting on a queue. PENDING is for
 * content that is sensitive but not a confident violation, and still goes
 * to the staff review queue. On any error, or when no model key is
 * configured, defaults to APPROVED -- the same "never let the AI layer be
 * the reason nobody can post" posture as the rest of this module; a human
 * moderator remains the backstop via reports, not this call.
 */
export async function moderateCommunityContent(input: { content: string }): Promise<CommunityModerationResult> {
  if (!hasTogetherKey()) return { status: 'APPROVED' }

  try {
    const client = togetherClient()
    const completion = await client.chat.completions.create({
      model: togetherModelFor(RESTORE_8B),
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You moderate posts for a Christian marriage-restoration community. This is not a general ' +
            'social network: only marriage/home-building, Christian faith, educative, and wholesome ' +
            "content belongs here. Classify the post as \"CLEAR\" (belongs, publish immediately), " +
            '"SENSITIVE" (borderline, off-topic, or needs a human to look at it before it is shown), or ' +
            '"OFF_POLICY" (hate speech, sexual content, harassment, spam, solicitation, or clearly ' +
            "unrelated to the community's purpose -- remove outright). Ordinary hard content -- " +
            'infidelity, divorce, grief, requests for prayer -- is CLEAR, not SENSITIVE; that is the ' +
            'point of the community. Reply with one JSON object: ' +
            '{"verdict": "CLEAR" | "SENSITIVE" | "OFF_POLICY", "reason": string | null}.',
        },
        { role: 'user', content: input.content.slice(0, 4000) },
      ],
    })

    const raw = completion.choices[0]?.message?.content
    if (!raw) return { status: 'APPROVED' }
    const parsed = JSON.parse(raw) as { verdict?: string; reason?: string | null }

    if (parsed.verdict === 'OFF_POLICY') return { status: 'REJECTED', reason: parsed.reason ?? undefined }
    if (parsed.verdict === 'SENSITIVE') return { status: 'PENDING', reason: parsed.reason ?? undefined }
    return { status: 'APPROVED' }
  } catch (err) {
    console.error('[ai/agents] moderateCommunityContent failed, defaulting to approved', err)
    return { status: 'APPROVED' }
  }
}
