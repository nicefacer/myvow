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
