import { zodSchema } from 'ai'
import { covenantResponseSchema, covenantResponseSchemaFor } from '@/lib/covenant-response-schema'

// A valid value for every assessmentFieldSchema entry in extractedFactsSchema.
const defaultAssessmentField = { value: null, confidenceScore: 0, sourceMessage: null }

// A complete, valid extracted_facts object -- real data rather than null, so
// this default satisfies both the base schema (where the field is merely
// optional) and covenantResponseSchemaFor's schema (where it is required and
// nullable): a present, well-typed value passes either way.
const defaultExtractedFacts = {
  primary_marriage_problem: defaultAssessmentField,
  infidelity_status: defaultAssessmentField,
  third_party_contact_status: defaultAssessmentField,
  date_of_recent_major_event: defaultAssessmentField,
  emotional_withdrawal_level: defaultAssessmentField,
  communication_quality: defaultAssessmentField,
  conflict_level: defaultAssessmentField,
  living_arrangement: defaultAssessmentField,
  separation_status: defaultAssessmentField,
  divorce_threat_status: defaultAssessmentField,
  children_involved: defaultAssessmentField,
  financial_vulnerability: defaultAssessmentField,
  safety_concerns: defaultAssessmentField,
  users_emotional_stability: defaultAssessmentField,
  husbands_accountability_indicators: defaultAssessmentField,
  users_immediate_decision: defaultAssessmentField,
  users_desired_outcome: defaultAssessmentField,
  existing_professional_support: defaultAssessmentField,
}

function base(over: Record<string, unknown> = {}) {
  return {
    acknowledgement: 'a',
    situation_summary: 'b',
    confirmed_facts: [],
    important_unknowns: [],
    emotional_state: 'steady',
    risk_level: 'low',
    immediate_grounding_action: 'breathe',
    next_steps: [],
    avoid_actions: [],
    biblical_principle: 'love',
    scripture_references: [],
    scripture_explanation: '',
    practical_assignment: '',
    personalised_prayer: '',
    recommended_pathway: '',
    follow_up_questions: [],
    human_escalation: { required: false, category: null, reason: null },
    extracted_facts: defaultExtractedFacts,
    upgrade_required: false,
    recommend_counselors: false,
    handoff: { member_requested: false, kind: null, budget: null, gender_preference: null, emergency: false },
    agreements: [],
    web_sources: [],
    pastoral_considerations: [],
    further_study: [],
    sermon_sources: [],
    ...over,
  }
}

describe('covenantResponseSchemaFor', () => {
  it('accepts a citation on the allowlist', () => {
    const schema = covenantResponseSchemaFor(['Ephesians 5:25'])
    expect(schema.safeParse(base({ scripture_references: ['Ephesians 5:25'] })).success).toBe(true)
  })

  // The regression pin. If a refactor widens this back to z.string(), the
  // whole generation-time guarantee silently disappears and this fails.
  it('rejects a citation not on the allowlist', () => {
    const schema = covenantResponseSchemaFor(['Ephesians 5:25'])
    expect(schema.safeParse(base({ scripture_references: ['Genesis 1:1'] })).success).toBe(false)
  })

  it('permits only an empty array when the allowlist is empty', () => {
    const schema = covenantResponseSchemaFor([])
    expect(schema.safeParse(base({ scripture_references: [] })).success).toBe(true)
    expect(schema.safeParse(base({ scripture_references: ['Genesis 1:1'] })).success).toBe(false)
  })

  // streamObject does not hand the model a Zod schema -- it converts it to
  // JSON Schema first. The constraint only binds the model if it survives that
  // conversion, so pin the actual serialised output using the SDK's own
  // bridge. Verified against ai@7: an enum lands as
  // {"type":"string","enum":[...]}, and the empty case as {"maxItems":0}.
  it('serialises the allowlist into the JSON Schema the model receives', () => {
    const populated = zodSchema(covenantResponseSchemaFor(['Ephesians 5:25']))
      .jsonSchema.properties.scripture_references
    expect(populated).toMatchObject({
      type: 'array',
      items: { type: 'string', enum: ['Ephesians 5:25'] },
    })
    // The description reaches the model alongside the enum, so it carries the
    // relevance instruction. Asserted, because dropping it to make a strict
    // toEqual pass would quietly remove that instruction from the prompt.
    expect(populated.description).toContain('Ephesians 5:25')
    expect(populated.description).toContain('genuinely relevant')

    const empty = zodSchema(covenantResponseSchemaFor([])).jsonSchema.properties
      .scripture_references
    expect(empty).toMatchObject({ type: 'array', items: { type: 'string' }, maxItems: 0 })
    expect(empty.description).toContain('none available this turn')
  })

  it('leaves every other field alone', () => {
    const schema = covenantResponseSchemaFor(['Ephesians 5:25'])
    expect(schema.safeParse(base({ risk_level: 'urgent' })).success).toBe(true)
    expect(schema.safeParse(base({ risk_level: 'catastrophic' })).success).toBe(false)
  })

  it('does not disturb the unconstrained schema used for scripted turns', () => {
    expect(
      covenantResponseSchema.safeParse(base({ scripture_references: ['Anything 1:1'] })).success
    ).toBe(true)
  })
})

describe('valid under strict JSON-schema decoding', () => {
  // OpenAI's strict mode requires every property to be listed in `required`.
  // @ai-sdk/openai defaults strictJsonSchema to true, so a schema that misses
  // one is rejected at generation time -- and the fallback, turning strict
  // off, silently removes the enum's power to constrain the model.
  function offenders(node: unknown, path = 'root', found: string[] = []): string[] {
    if (!node || typeof node !== 'object') return found
    const n = node as Record<string, unknown>
    if (n.type === 'object' && n.properties && typeof n.properties === 'object') {
      const props = Object.keys(n.properties as Record<string, unknown>)
      const required = new Set((n.required as string[]) ?? [])
      for (const p of props) if (!required.has(p)) found.push(`${path}.${p}`)
    }
    for (const [k, v] of Object.entries(n)) offenders(v, `${path}.${k}`, found)
    return found
  }

  it('lists every property of every object as required', () => {
    const schema = zodSchema(covenantResponseSchemaFor(['Ephesians 5:25'])).jsonSchema
    expect(offenders(schema)).toEqual([])
  })

  it('is still valid with an empty allowlist', () => {
    const schema = zodSchema(covenantResponseSchemaFor([])).jsonSchema
    expect(offenders(schema)).toEqual([])
  })

  it('accepts null for the three formerly-optional fields', () => {
    const schema = covenantResponseSchemaFor(['Ephesians 5:25'])
    expect(
      schema.safeParse(
        base({ extracted_facts: null, upgrade_required: null, recommend_counselors: null })
      ).success
    ).toBe(true)
  })

  it('leaves the scripted-reply schema optional', () => {
    // Crisis and firewall replies are authored by us, not generated, and must
    // not be forced to carry these fields.
    expect(covenantResponseSchema.safeParse(base()).success).toBe(true)
  })
})

// Web sources get the scripture treatment: the answer can cite only a page
// this turn's search actually fetched.
describe('covenantResponseSchemaFor web sources', () => {
  it('accepts a page the search returned', () => {
    const schema = covenantResponseSchemaFor([], ['https://example.org/a'])
    expect(
      schema.safeParse(base({ web_sources: [{ title: 'A', url: 'https://example.org/a' }] })).success
    ).toBe(true)
  })

  it('rejects a page the search did not return', () => {
    const schema = covenantResponseSchemaFor([], ['https://example.org/a'])
    expect(
      schema.safeParse(base({ web_sources: [{ title: 'B', url: 'https://evil.example/b' }] })).success
    ).toBe(false)
  })

  it('permits no sources when nothing was searched', () => {
    const schema = covenantResponseSchemaFor([])
    expect(schema.safeParse(base({ web_sources: [] })).success).toBe(true)
    expect(
      schema.safeParse(base({ web_sources: [{ title: 'A', url: 'https://example.org/a' }] })).success
    ).toBe(false)
  })

  // Every generated turn has to say what it knows about a handoff, because
  // the server gate reads it (src/lib/chatrestore/handoff.ts).
  it('requires the handoff object on a generated turn', () => {
    const schema = covenantResponseSchemaFor([])
    expect(schema.safeParse(base({ handoff: undefined })).success).toBe(false)
  })
})

/**
 * A cited sermon gets the scripture treatment: only a sermon this turn's
 * retrieval actually returned can be named. "Never attribute teachings to
 * preachers who never made them" is the requirement, and an enum is the only
 * form of it the model cannot talk its way past.
 */
describe('covenantResponseSchemaFor sermon sources', () => {
  const LABELS = ['Covenant Love by Pastor Ade']

  it('accepts a sermon retrieval returned', () => {
    const schema = covenantResponseSchemaFor([], [], LABELS)
    expect(schema.safeParse(base({ sermon_sources: LABELS })).success).toBe(true)
  })

  it('rejects a sermon retrieval did not return', () => {
    const schema = covenantResponseSchemaFor([], [], LABELS)
    expect(
      schema.safeParse(base({ sermon_sources: ['Invented Sermon by Pastor Ade'] })).success
    ).toBe(false)
  })

  // A real preacher's name on a sermon they never gave is the misattribution
  // the requirement actually names.
  it('rejects a real preacher cited for a sermon that was not retrieved', () => {
    const schema = covenantResponseSchemaFor([], [], LABELS)
    expect(
      schema.safeParse(base({ sermon_sources: ['Covenant Love by Pastor Someone Else'] })).success
    ).toBe(false)
  })

  it('permits only an empty list when no sermon was retrieved', () => {
    const schema = covenantResponseSchemaFor([])
    expect(schema.safeParse(base({ sermon_sources: [] })).success).toBe(true)
    expect(schema.safeParse(base({ sermon_sources: LABELS })).success).toBe(false)
  })

  // The enum only binds the model if it survives conversion to JSON Schema.
  it('serialises the retrieved sermons into the JSON Schema the model receives', () => {
    const populated = zodSchema(covenantResponseSchemaFor([], [], LABELS)).jsonSchema.properties
      .sermon_sources
    expect(populated).toMatchObject({
      type: 'array',
      items: { type: 'string', enum: LABELS },
    })

    const empty = zodSchema(covenantResponseSchemaFor([])).jsonSchema.properties.sermon_sources
    expect(empty).toMatchObject({ type: 'array', items: { type: 'string' }, maxItems: 0 })
  })

  it('leaves the scripted-reply schema unconstrained', () => {
    expect(
      covenantResponseSchema.safeParse(base({ sermon_sources: ['Anything At All'] })).success
    ).toBe(true)
  })
})

/**
 * The two sections the response had no field for. Both are generated prose, so
 * the verifier scans them for citations like every other rendered string.
 */
describe('covenantResponseSchemaFor new guidance sections', () => {
  it('requires both on a generated turn, so the model cannot omit them', () => {
    const schema = covenantResponseSchemaFor([])
    expect(schema.safeParse(base({ pastoral_considerations: undefined })).success).toBe(false)
    expect(schema.safeParse(base({ further_study: undefined })).success).toBe(false)
  })

  it('accepts them filled', () => {
    const schema = covenantResponseSchemaFor([])
    expect(
      schema.safeParse(
        base({
          pastoral_considerations: ['Her safety comes before any reconciliation step.'],
          further_study: ['Sit with what you read this week before deciding anything.'],
        })
      ).success
    ).toBe(true)
  })

  // Crisis and firewall replies are authored by us and carry neither.
  it('leaves them optional for scripted turns', () => {
    expect(
      covenantResponseSchema.safeParse(
        base({ pastoral_considerations: undefined, further_study: undefined })
      ).success
    ).toBe(true)
  })
})
