/**
 * @jest-environment node
 */

/**
 * The guardrail end to end.
 *
 * Every other suite tests one module. This one composes them the way
 * `src/app/api/chatrestore/chat/route.ts` does -- retrieval sources in,
 * checked against the corpus, schema narrowed, response generated, response
 * verified and sanitised -- because the modules being individually correct is
 * not the same claim as the guardrail working.
 *
 * DATABASE_URL is repointed at myvow_test before the module under test is
 * required, matching the sibling integration suites. A static import would
 * build Prisma's singleton against the dev database first.
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

const { prisma } = require('@/lib/prisma')
const { ensureWebEdition } = require('./helpers/web-edition')
const { buildAllowlist } = require('@/lib/scripture/allowlist')
const { filterToCorpus, lookupVerses } = require('@/lib/scripture/corpus')
const { verifyAndSanitiseTurn } = require('@/lib/scripture/turn')
const { covenantResponseSchemaFor } = require('@/lib/covenant-response-schema')

const EPH_525 =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'
const LICENSE = 'World English Bible (WEB). Public Domain.'

/** What retrieval injected this turn: one approved article, one sermon chunk. */
const RETRIEVAL_SOURCES = [
  { reference: 'Ephesians 5:25', body: 'Husbands are called to sacrificial love.' },
  { body: 'Our pastor preached on Colossians 3:13 last spring.' },
]

beforeAll(async () => {
  // The registry row these verses point at. A suite cannot assume the
  // migration's row survived whatever ran before it; see the helper.
  await ensureWebEdition(prisma)
  await prisma.scriptureVerse.deleteMany({ where: { translation: 'WEB' } })
  await prisma.scriptureVerse.createMany({
    data: [
      { translation: 'WEB', book: 'Ephesians', chapter: 5, verse: 25, text: EPH_525, licenseNote: LICENSE },
      {
        translation: 'WEB', book: 'Colossians', chapter: 3, verse: 13,
        text: 'bearing with one another, and forgiving each other, if any man has a complaint against any;',
        licenseNote: LICENSE,
      },
    ],
  })
})

afterAll(async () => {
  await prisma.scriptureVerse.deleteMany({ where: { translation: 'WEB' } })
  await prisma.$disconnect()
})

/** The allowlist as the route would build it: retrieval, then the corpus. */
async function retrievedAllowlist(): Promise<string[]> {
  return filterToCorpus(buildAllowlist(RETRIEVAL_SOURCES))
}

describe('the allowlist is exactly what retrieval supplied', () => {
  it('collects citations from the article and the sermon', () => {
    expect(buildAllowlist(RETRIEVAL_SOURCES)).toEqual(['Colossians 3:13', 'Ephesians 5:25'])
  })

  it('is empty when retrieval found nothing', () => {
    expect(buildAllowlist([{ body: 'General advice about active listening.' }])).toEqual([])
  })

  it('keeps only what the corpus actually has', async () => {
    expect(await retrievedAllowlist()).toEqual(['Colossians 3:13', 'Ephesians 5:25'])
  })
})

describe('generation-time constraint', () => {
  const base = {
    acknowledgement: 'a', situation_summary: 'b', confirmed_facts: [], important_unknowns: [],
    emotional_state: 'steady', risk_level: 'low', immediate_grounding_action: 'breathe',
    next_steps: [], avoid_actions: [], biblical_principle: 'love', scripture_references: [] as string[],
    scripture_explanation: '', practical_assignment: '', personalised_prayer: '',
    recommended_pathway: '', follow_up_questions: [],
    human_escalation: { required: false, category: null, reason: null },
    // Required-and-nullable under strict decoding, not optional: see
    // covenantResponseSchemaFor.
    extracted_facts: null, upgrade_required: null, recommend_counselors: null,
    // Required by covenantResponseSchemaFor's strict decoding too, and absent
    // here until 2026-11-18: the fixture had drifted behind the schema, so
    // both assertions expecting a VALID object failed while the two expecting
    // an invalid one passed for the wrong reason. A fixture that is invalid
    // for a reason the test is not about asserts nothing.
    handoff: {
      member_requested: false,
      kind: null,
      budget: null,
      gender_preference: null,
      emergency: false,
    },
    agreements: [],
    web_sources: [],
    // Added 2026-11-23, when the fixture drifted behind the schema a second
    // time in the same way. See the guard below.
    source_comparison: null,
    source_comparison_scope: null,
  }

  // The drift above happened twice, and both times it was invisible: the
  // assertions expecting a VALID object failed, and the ones expecting an
  // INVALID object kept passing for a reason the test was not about. This
  // names it instead. Every key the live schema requires must be in the
  // fixture, so adding a required field to the schema fails here with the
  // field's name rather than as four confusing assertion failures elsewhere.
  it('REGRESSION: the fixture carries every key the live schema requires', async () => {
    const schema = covenantResponseSchemaFor(await retrievedAllowlist())
    const required = Object.entries(schema.shape)
      .filter(([, def]) => !(def as { isOptional?: () => boolean }).isOptional?.())
      .map(([key]) => key)
    expect(required.filter((key) => !(key in base))).toEqual([])
  })

  it('accepts a retrieved citation', async () => {
    const schema = covenantResponseSchemaFor(await retrievedAllowlist())
    expect(schema.safeParse({ ...base, scripture_references: ['Ephesians 5:25'] }).success).toBe(true)
  })

  // The load-bearing guarantee: a citation retrieval never supplied cannot be
  // represented at all, so the model cannot emit one.
  it('makes an unretrieved citation unrepresentable', async () => {
    const schema = covenantResponseSchemaFor(await retrievedAllowlist())
    expect(schema.safeParse({ ...base, scripture_references: ['Genesis 1:1'] }).success).toBe(false)
  })

  it('permits only an empty array when retrieval found nothing', () => {
    const schema = covenantResponseSchemaFor([])
    expect(schema.safeParse({ ...base, scripture_references: [] }).success).toBe(true)
    expect(schema.safeParse({ ...base, scripture_references: ['Ephesians 5:25'] }).success).toBe(false)
  })
})

describe('free-text net, against the real corpus', () => {
  it('passes a faithful quotation of a retrieved verse', async () => {
    const result = await verifyAndSanitiseTurn({
      object: {
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Paul writes "Husbands, love your wives, even as Christ also loved the assembly".',
      },
      allowlist: await retrievedAllowlist(),
      lookupVerses,
    })
    expect(result.violations).toEqual([])
  })

  it('catches a citation retrieval never supplied, hidden in prose', async () => {
    const result = await verifyAndSanitiseTurn({
      object: { scripture_references: [], scripture_explanation: 'As Genesis 1:1 reminds us, beginnings matter.' },
      allowlist: await retrievedAllowlist(),
      lookupVerses,
    })
    expect(result.violations[0].kind).toBe('unlisted_citation')
  })

  it('catches invented words attributed to a retrieved verse', async () => {
    const result = await verifyAndSanitiseTurn({
      object: {
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Ephesians 5:25 says "you must obey every strict financial command".',
      },
      allowlist: await retrievedAllowlist(),
      lookupVerses,
    })
    expect(result.violations[0].kind).toBe('wording_mismatch')
  })

  it('catches a compact-ordinal citation used to evade', async () => {
    const result = await verifyAndSanitiseTurn({
      object: { scripture_references: [], personalised_prayer: 'Father, as 1Co 13:4 teaches, make me patient.' },
      allowlist: await retrievedAllowlist(),
      lookupVerses,
    })
    expect(result.violations[0].citation).toBe('1 Corinthians 13:4')
  })
})

describe('what the user is left with', () => {
  it('keeps the pastoral guidance and drops only the scripture', async () => {
    const response = {
      acknowledgement: 'That sounds exhausting, and you are not failing.',
      situation_summary: 'Months of silence at home.',
      next_steps: ['Ask for ten minutes tonight.'],
      scripture_references: [],
      scripture_explanation: 'As Genesis 1:1 reminds us, beginnings matter.',
    }
    const result = await verifyAndSanitiseTurn({
      object: response,
      allowlist: await retrievedAllowlist(),
      lookupVerses,
    })
    const cleaned = result.persisted as Record<string, unknown>

    expect(cleaned.acknowledgement).toBe('That sounds exhausting, and you are not failing.')
    expect(cleaned.situation_summary).toBe('Months of silence at home.')
    expect(cleaned.next_steps).toEqual(['Ask for ten minutes tonight.'])
    expect(cleaned.scripture_references).toEqual([])
    expect(cleaned.scripture_explanation).toBe('')
  })
})

describe('degradation', () => {
  // A corpus outage must weaken the wording check without disabling the
  // allowlist check. Losing both would turn an outage into an open door.
  it('still refuses an unretrieved citation when no verse text is available', async () => {
    const result = await verifyAndSanitiseTurn({
      object: { scripture_references: [], scripture_explanation: 'See Genesis 1:1.' },
      allowlist: ['Ephesians 5:25'],
      lookupVerses: async () => {
        throw new Error('corpus unavailable')
      },
    })
    expect(result.violations.map((v: { kind: string }) => v.kind)).toEqual(['unlisted_citation'])
  })

  it('declines to judge wording it cannot look up', async () => {
    const result = await verifyAndSanitiseTurn({
      object: {
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Ephesians 5:25 says "anything at all it likes".',
      },
      allowlist: ['Ephesians 5:25'],
      lookupVerses: async () => {
        throw new Error('corpus unavailable')
      },
    })
    expect(result.violations).toEqual([])
  })
})

describe('what the model failed to produce', () => {
  it('refuses to send a turn the model could not produce', async () => {
    const result = await verifyAndSanitiseTurn({
      object: undefined,
      allowlist: await filterToCorpus(['Ephesians 5:25']),
      lookupVerses,
    })
    expect(result.persisted).toBeNull()
    expect(result.events[0].ruleId).toBe('schema_rejected')
  })

  it('drops a nonexistent verse from the allowlist before it can be cited', async () => {
    expect(await filterToCorpus(['Ephesians 5:25', 'Ephesians 7:1'])).toEqual(['Ephesians 5:25'])
  })
})

export {}
