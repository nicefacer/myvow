import { generateObject } from 'ai'
import { openai } from '@ai-sdk/openai'
import { z } from 'zod'
import { buildTriagePayload, type TriageInput } from '@/lib/escrow/triage-payload'

/**
 * AI triage for a dispute claim.
 *
 * Two constraints define this module.
 *
 * It never sees counseling content. What the model may be shown is defined by
 * TriageInput in triage-payload.ts, which is a pure module precisely so that
 * boundary is testable without this file's AI SDK import.
 *
 * It never proposes a refund figure. A suggested number anchors reviewers hard
 * enough that "a human finalises every refund" becomes rubber-stamping in
 * practice, and it would let a model change silently shift outcomes across
 * counselors' incomes.
 */

export const TRIAGE_MODEL_VERSION = 'gpt-4o/dispute-triage-v1'

export type { TriageInput }
export { buildTriagePayload }

/** The brief a human reviewer reads. Deliberately contains no amount. */
const briefSchema = z.object({
  what_was_promised: z.string(),
  what_the_client_says_happened: z.string(),
  what_the_counselor_says: z.string(),
  points_of_agreement: z.array(z.string()),
  points_of_conflict: z.array(z.string()),
  evidence_gaps: z
    .array(z.string())
    .describe('What a reviewer would need in order to decide, but does not have'),
  scope_reference: z
    .string()
    .describe('Which part of the agreed scope this turns on, or that none was written'),
  pattern_note: z
    .string()
    .describe("Whether this counselor's dispute history is notable, stated factually"),
})

export async function runTriage(
  input: TriageInput
): Promise<{ brief: object; inputHash: string; modelVersion: string }> {
  const { payload, inputHash } = buildTriagePayload(input)

  const { object } = await generateObject({
    model: openai('gpt-4o'),
    schema: briefSchema,
    temperature: 0.2,
    messages: [
      {
        role: 'system',
        content: `You prepare briefs on marketplace service disputes for a human reviewer.

Organise the material. Do NOT decide anything and do NOT suggest a refund
amount or percentage — a human makes that decision, and a number from you
would anchor them.

Judge only against the written scope agreement where one exists. If none
exists, say so plainly in scope_reference: that absence is itself the most
important thing for the reviewer to know.

Be even-handed. The counselor's income and the client's money are both at
stake. State the dispute history as a fact, not as a verdict.`,
      },
      { role: 'user', content: payload },
    ],
  })

  return { brief: object, inputHash, modelVersion: TRIAGE_MODEL_VERSION }
}
