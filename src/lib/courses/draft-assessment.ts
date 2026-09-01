import { generateText } from 'ai'
import { openai } from '@ai-sdk/openai'
import { buildDraftPayload, type DraftInput } from '@/lib/courses/draft-payload'

/**
 * The AI's draft read of a couple's reflection answers, for a human reviewer.
 *
 * Two constraints, both the same ones the dispute triage keeps.
 *
 * It sees course reflections and nothing else -- never counseling content,
 * never a case profile, never the objective score. What it may be shown is
 * defined by DraftInput in draft-payload.ts, which is a pure module precisely
 * so that boundary is testable without this file's AI SDK import.
 *
 * It never proposes a pass or a fail. The score is calculated deterministically
 * in scoring.ts, and this draft exists to help a reviewer read two paragraphs
 * quickly, not to decide anything.
 */

export const DRAFT_MODEL_VERSION = 'gpt-4o-mini/course-reflection-draft-v1'

export type { DraftInput }
export { buildDraftPayload }

/**
 * Returns null rather than throwing when the model is unavailable.
 *
 * The draft is an aid, never a gate: a reviewer with the objective score and
 * the raw answers can still decide, and a certificate must not be blocked
 * because an API was down.
 */
export async function runDraftAssessment(
  input: DraftInput
): Promise<{ draft: string; modelVersion: string } | null> {
  if (input.reflections.length === 0) return null

  const { payload } = buildDraftPayload(input)

  try {
    const { text } = await generateText({
      model: openai('gpt-4o-mini'),
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: `You summarise a couple's written reflections from a marriage preparation course, for a staff reviewer who will decide whether to issue a certificate.

Write three or four sentences. Say what the couple engaged with seriously and
anything a reviewer should look at more closely — an answer that is blank,
evasive, or raises a welfare concern.

Do NOT suggest a pass or a fail, a score, or whether a certificate should be
issued. That is the reviewer's decision and a suggestion from you would anchor
it. Do not quote at length; the reviewer can read the answers themselves.`,
        },
        { role: 'user', content: payload },
      ],
    })
    return { draft: text, modelVersion: DRAFT_MODEL_VERSION }
  } catch (err) {
    console.error('[course] draft assessment unavailable', err)
    return null
  }
}
