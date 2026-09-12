import { z } from 'zod'

/**
 * The contract between the assistant and the chat client.
 *
 * Lives here rather than inline in the route because scripted responses --
 * crisis text, firewall care redirects -- must conform to exactly the same
 * shape, so the client renders them as ordinary turns with no special-casing.
 */

export const assessmentFieldSchema = z.object({
  value: z.string().nullable().describe('The assessed value or status'),
  confidenceScore: z
    .number()
    .min(0)
    .max(100)
    .describe('0-100 confidence based on user statements'),
  sourceMessage: z
    .string()
    .nullable()
    .describe('The exact quote from the user that justifies this value'),
})

export const extractedFactsSchema = z.object({
  primary_marriage_problem: assessmentFieldSchema,
  infidelity_status: assessmentFieldSchema,
  third_party_contact_status: assessmentFieldSchema,
  date_of_recent_major_event: assessmentFieldSchema,
  emotional_withdrawal_level: assessmentFieldSchema,
  communication_quality: assessmentFieldSchema,
  conflict_level: assessmentFieldSchema,
  living_arrangement: assessmentFieldSchema,
  separation_status: assessmentFieldSchema,
  divorce_threat_status: assessmentFieldSchema,
  children_involved: assessmentFieldSchema,
  financial_vulnerability: assessmentFieldSchema,
  safety_concerns: assessmentFieldSchema,
  users_emotional_stability: assessmentFieldSchema,
  husbands_accountability_indicators: assessmentFieldSchema,
  users_immediate_decision: assessmentFieldSchema,
  users_desired_outcome: assessmentFieldSchema,
  existing_professional_support: assessmentFieldSchema,
})

export const covenantResponseSchema = z.object({
  acknowledgement: z.string(),
  situation_summary: z.string(),
  confirmed_facts: z.array(z.string()),
  important_unknowns: z.array(z.string()),
  emotional_state: z.string(),
  risk_level: z.enum(['low', 'moderate', 'high', 'urgent']),
  immediate_grounding_action: z.string(),
  next_steps: z.array(z.string()),
  avoid_actions: z.array(z.string()),
  biblical_principle: z.string(),
  scripture_references: z.array(z.string()),
  scripture_explanation: z.string(),
  practical_assignment: z.string(),
  personalised_prayer: z.string(),
  recommended_pathway: z.string(),
  follow_up_questions: z.array(z.string()),
  human_escalation: z.object({
    required: z.boolean(),
    category: z.string().nullable(),
    reason: z.string().nullable(),
  }),
  extracted_facts: extractedFactsSchema
    .optional()
    .describe(
      'If new facts emerge, update these 18 assessment fields. Only output this if confidence in a new value is high (>60%).'
    ),
  upgrade_required: z.boolean().optional().describe('True if the user has hit their tier limit'),
  recommend_counselors: z
    .boolean()
    .optional()
    .describe(
      'True when the member is asking for human help and has been offered a counsellor. The client turns this into an opt-in button; the marketplace selection itself happens server-side.'
    ),
})

export type CovenantResponse = z.infer<typeof covenantResponseSchema>

/**
 * The response contract for one live turn, with scripture citation restricted
 * to what retrieval actually supplied.
 *
 * This is the load-bearing half of the scripture guardrail. Narrowing the
 * field to an enum makes an off-allowlist citation unrepresentable rather than
 * merely discouraged -- the same move as the composite foreign key that makes
 * a clinical extension row unable to attach to a pastoral counselor.
 *
 * It has to be built per request because the allowlist is per request. The
 * unconstrained covenantResponseSchema above stays exactly as it was: scripted
 * crisis and firewall turns are authored by us, not generated, and are not
 * subject to this check.
 */
export function covenantResponseSchemaFor(allowlist: string[]) {
  // z.enum needs a non-empty tuple. An empty allowlist is a normal turn -- it
  // means retrieval found nothing -- and the right shape for it is a field
  // that can only ever be the empty array.
  //
  // Deliberately z.array(z.string()).max(0) rather than z.array(z.never()).
  // The AI SDK converts this schema to JSON Schema for the model, and z.never
  // has no clean JSON Schema representation; .max(0) becomes a plain
  // {"type":"array","maxItems":0}, which every provider understands. Both
  // reject a non-empty array, so the guarantee is identical and only the
  // serialisation differs.
  const references =
    allowlist.length === 0
      ? z.array(z.string()).max(0)
      : z.array(z.enum(allowlist as [string, ...string[]]))

  return covenantResponseSchema.extend({
    scripture_references: references.describe(
      'Only these exact references may be cited, and only when genuinely relevant: ' +
        (allowlist.length === 0 ? '(none available this turn)' : allowlist.join('; '))
    ),
    // Required and nullable rather than optional. OpenAI's strict decoding
    // requires every property in `required`, and @ai-sdk/openai defaults
    // strictJsonSchema to true. An invalid schema fails every turn -- and the
    // tempting fix, turning strict off, would quietly remove the enum's power
    // to stop a fabricated citation being generated in the first place.
    //
    // The base schema above keeps them optional, because scripted crisis,
    // care-redirect and upgrade replies are authored by us and never generated.
    extracted_facts: extractedFactsSchema
      .nullable()
      .describe('Updated assessment fields, or null if nothing new emerged this turn.'),
    upgrade_required: z
      .boolean()
      .nullable()
      .describe('Always null here; the server decides tier limits.'),
    recommend_counselors: z
      .boolean()
      .nullable()
      .describe('True when the member is asking for human help, otherwise false or null.'),
  })
}
