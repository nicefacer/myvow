import { zodSchema } from 'ai'
import { covenantResponseSchema, covenantResponseSchemaFor } from '@/lib/covenant-response-schema'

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
