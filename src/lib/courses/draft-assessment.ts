import { generateText } from 'ai'
import { restoreModel, RESTORE_8B } from '@/lib/ai/together'
import { buildDraftPayload, type DraftInput } from '@/lib/courses/draft-payload'
import { SYSTEM_PROMPT_CONFIG } from '@/lib/ai-prompt-config'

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

export const DRAFT_MODEL_VERSION = 'myvow-restore-8b/course-reflection-draft-v1'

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
      // Qwen3.6-35B-A3B on Together AI: summarising two paragraphs for a
      // reviewer is screening work, the small model's job.
      model: restoreModel(RESTORE_8B),
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: SYSTEM_PROMPT_CONFIG.course_draft_assessment_instruction,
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
