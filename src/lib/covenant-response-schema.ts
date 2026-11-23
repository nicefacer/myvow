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

/**
 * The kinds of person a member can be handed to. `medical_doctor` covers
 * psychiatrists too; there is no doctors marketplace yet, so the server never
 * turns that answer into a marketplace offer (src/lib/chatrestore/handoff.ts).
 */
export const HANDOFF_KINDS = ['pastor', 'licensed_counselor', 'certified_coach', 'medical_doctor'] as const

/**
 * What the assistant knows about a possible handoff, rebuilt every turn from
 * the member's own words. The server reads it to decide whether the counselor
 * offer may be shown at all -- see gateCounselorOffer.
 */
export const handoffSchema = z.object({
  member_requested: z
    .boolean()
    .describe('True only if the member has said, in their own words, that they want to see a person'),
  kind: z.enum(HANDOFF_KINDS).nullable().describe('What kind of person fits, or null if not yet known'),
  budget: z
    .string()
    .nullable()
    .describe('What the member said they can afford, in their words, or null if not yet known'),
  gender_preference: z
    .enum(['man', 'woman', 'no_preference'])
    .nullable()
    .describe('Who the member would prefer to see, or null if not yet known'),
  emergency: z.boolean().describe('True if anyone may be in danger -- that is rule 5, not a handoff'),
})

/** What a member can agree to in conversation. Each one is filed with a reference the member never sees. */
export const AGREEMENT_KINDS = [
  'next_step',
  'assignment',
  'fact_confirmed',
  'handoff_consent',
  'guidance_helped',
] as const

export const agreementSchema = z.object({
  kind: z.enum(AGREEMENT_KINDS),
  summary: z.string().describe('One sentence, in your words, saying what the member agreed to'),
})

export const webSourceSchema = z.object({
  title: z.string(),
  url: z.string(),
})

/**
 * One source's position, when an answer reports that a library's sources
 * differ.
 *
 * Bounded in every field. The length caps are a prompt budget, like everything
 * else here; what matters more is that `source` and `citations` are narrowed to
 * enums in the per-request version below, so neither an invented preacher nor
 * an unsupplied verse can be generated at all.
 *
 * The attribution is the part worth being strict about. A fabricated verse is
 * caught by the corpus -- there is a text to check it against. A fabricated
 * position in a named pastor's mouth has no corpus, and their congregation
 * would be right to complain. So the only sources nameable are the ones
 * retrieval actually returned.
 */
export const sourcePositionSchema = z.object({
  source: z.string().describe('Exactly one of the sources supplied this turn.'),
  position: z
    .string()
    .max(600)
    .describe("What this source says, in one or two sentences, in the source's own sense."),
  citations: z
    .array(z.string())
    .max(8)
    .describe('The references this source gives for its position. May be empty.'),
})

/**
 * Whether a library's own sources differ on what was asked, and how.
 *
 * `differs: false` is a real answer and the common one: a congregation with
 * one preacher on file will never have sources that differ. What it must not
 * be read as is "there is no disagreement about this" -- the comparison ranged
 * over one library. comparisonScope in src/lib/knowledge/comparison.ts carries
 * that sentence, the prompt states it, and the UI renders it.
 */
export const sourceComparisonSchema = z.object({
  differs: z
    .boolean()
    .describe('True only when the supplied sources genuinely say different things.'),
  positions: z
    .array(sourcePositionSchema)
    .max(8)
    .describe('One entry per source that holds a distinct position. Empty when they agree.'),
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
  /** Optional here: scripted turns are authored by us and carry none of these. */
  handoff: handoffSchema.optional(),
  agreements: z.array(agreementSchema).optional(),
  web_sources: z.array(webSourceSchema).optional(),
  // nullable AND optional: a generated turn carries null when the sources did
  // not differ, and a scripted turn carries nothing at all. Accepting only
  // undefined would reject the very object the per-request schema produces.
  source_comparison: sourceComparisonSchema.nullable().optional(),
  /**
   * What was compared, and what was not. Set by the server, never generated.
   *
   * The per-request schema below pins this to null, so a model cannot author
   * it. That is the point: the sentence is a statement of fact about which
   * library was searched, and a model writing its own version of it could
   * widen the claim to the whole of Christian teaching in a turn where one
   * congregation's two sermons were read.
   */
  source_comparison_scope: z.string().nullable().optional(),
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
export function covenantResponseSchemaFor(
  allowlist: string[],
  webUrls: string[] = [],
  sourceLabels: string[] = []
) {
  // The web sources get the scripture treatment: the only URLs that can be
  // generated are the ones this turn's search actually fetched.
  const sources =
    webUrls.length === 0
      ? z.array(webSourceSchema).max(0)
      : z.array(z.object({ title: z.string(), url: z.enum(webUrls as [string, ...string[]]) }))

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

  // Attribution gets the scripture treatment too: the only sources nameable are
  // the ones retrieval returned this turn. With none, the field can only be the
  // empty array, for the reason given above about z.never.
  const comparison = z.object({
    differs: z.boolean(),
    positions:
      sourceLabels.length === 0
        ? z.array(sourcePositionSchema).max(0)
        : z.array(
            sourcePositionSchema.extend({
              source: z.enum(sourceLabels as [string, ...string[]]),
              citations: references,
            })
          ),
  })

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
      .describe(
        'True only when the member asked for a person and every handoff field is known (rule 6), otherwise false or null.'
      ),
    handoff: handoffSchema.describe('What you know so far about a possible handoff, from the member\'s own words.'),
    agreements: z
      .array(agreementSchema)
      .describe('What the member clearly agreed to in their latest message. Usually empty.'),
    web_sources: sources.describe(
      'The pages from the web_context block that you relied on. Empty when there is no block or you used none.'
    ),
    // Pinned to null: the server states what was compared. See the field's
    // note on the base schema.
    source_comparison_scope: z
      .null()
      .describe('Always null; the server states what was compared.'),
    // Required and nullable, for the strict-decoding reason given above.
    source_comparison: comparison
      .nullable()
      .describe(
        'Set this only when the supplied sources genuinely differ on what was asked. ' +
          'Attribute each position to exactly one supplied source' +
          (sourceLabels.length === 0
            ? '. No sources were supplied this turn, so leave positions empty.'
            : `: ${sourceLabels.join('; ')}`)
      ),
  })
}
