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
