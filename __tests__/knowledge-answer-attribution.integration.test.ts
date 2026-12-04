/**
 * @jest-environment node
 */

/**
 * The loop the whole subsystem exists to close: a contributor's material is
 * retrieved, quoted, credited, and the use shows up on their own report.
 *
 * The chat route is too large to drive from a test, so this exercises the four
 * functions it strings together, in the order it strings them, against the
 * real database:
 *
 *     reachFor -> searchKnowledge -> usedPassages(final answer) -> recordAttribution
 *                                                                        |
 *                                             resourceAttributionSummary <+
 *
 * The property worth the test is the third arrow. An attribution is recorded
 * from the FINAL answer, so a passage that reached the prompt and was ignored
 * leaves no trace on anybody's report -- which is what makes the number a
 * contributor reads worth reading.
 */
export {}

const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { reachFor, setLibraryChoice } = require('@/lib/knowledge/reach')
const { searchKnowledge } = require('@/lib/knowledge/search')
const { usedPassages } = require('@/lib/knowledge/quoted')
const { buildKnowledgeGrounding } = require('@/lib/knowledge/grounding')
const { recordAttributions, resourceAttributionSummary } = require('@/lib/knowledge/attribution')
const { PLATFORM_SCRIPTURE_CONTEXT } = require('@/lib/scripture/context')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

// The canon and edition these fixtures are seeded in. Named outright rather
// than defaulted: src/lib/scripture/context.ts forbids the answer path falling
// back to the platform context silently, so every caller states its own.
const SCRIPTURE = PLATFORM_SCRIPTURE_CONTEXT
const RUN = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const PASSAGE =
  'The covenant of marriage is not a contract between two people only, but a promise made before God and the congregation that witnessed it.'
const CREDIT = `Marshall Keeble ${RUN}, courtesy of Central archive`

const noVerses = async () => new Map<string, string>()

let denominationId: string
let contributorId: string
let resourceId: string
let subjectId: string

function vector(): number[] {
  const v = new Array(384).fill(0)
  v[0] = 1
  return v
}

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  const denomination = await prisma.denomination.create({
    data: { name: `Answer ${RUN}`, slug: `answer-${RUN}` },
    select: { id: true },
  })
  denominationId = denomination.id

  const contributor = await prisma.knowledgeContributor.create({
    data: {
      denominationId,
      kind: 'CONGREGATION',
      displayName: `Central archive ${RUN}`,
      slug: `central-${RUN}`,
      contactEmail: 'archive@example.test',
      registeredByUserId: 'staff-test',
      privacyNoticeVersion: 'test',
      status: 'VERIFIED',
    },
    select: { id: true },
  })
  contributorId = contributor.id

  const resource = await prisma.knowledgeResource.create({
    data: {
      denominationId,
      contributorId,
      title: `On covenant ${RUN}`,
      resourceType: 'SERMON',
      sourceType: 'TEXT',
      status: 'READY',
    },
    select: { id: true },
  })
  resourceId = resource.id

  await prisma.resourcePermissionGrant.create({
    data: {
      resourceId,
      contributorId,
      denominationId,
      licenseKind: 'PERMISSION_GRANTED',
      rightsBasis: 'OWN_WORK',
      allowIndexing: true,
      allowQuotation: true,
      attributionRequired: true,
      attributionText: CREDIT,
      grantedByUserId: 'staff-test',
      grantedByName: 'An Elder',
      termsText: 'test terms',
      termsHash: 'f'.repeat(64),
      termsVersion: 1,
    },
  })

  const chunk = await prisma.resourceChunk.create({
    data: { resourceId, denominationId, contributorId, ordinal: 0, content: PASSAGE },
    select: { id: true },
  })
  await prisma.$executeRawUnsafe(
    `UPDATE resource_chunks SET embedding = '[${vector().join(',')}]'::vector WHERE id = '${chunk.id}'`
  )

  const user = await prisma.user.create({
    data: {
      email: `member-${RUN}@example.test`,
      firstName: 'Test',
      lastName: 'Member',
      password: 'x',
    },
    select: { subjectId: true },
  })
  subjectId = user.subjectId
  // No church: this member reaches the library only because they chose it,
  // which is the case the product decision exists to serve.
  await setLibraryChoice({ subjectId, denominationId, enabled: true })
})

afterAll(async () => {
  await prisma.$disconnect()
})

/** The answer path, from reach to the hits the model would be shown. */
async function retrieve() {
  const libraries = await reachFor(subjectId)
  expect(libraries.map((l: { denominationId: string }) => l.denominationId)).toEqual([
    denominationId,
  ])
  const hits = await searchKnowledge({
    scripture: SCRIPTURE,
    denominationId: libraries[0].denominationId,
    queryEmbedding: vector(),
    lookupVerses: noVerses,
  })
  return hits
}

/** What the route does after the verifier has passed the turn. */
async function recordFrom(answerObject: unknown, hits: { content: string }[]) {
  const used = usedPassages(JSON.stringify(answerObject), hits)
  await recordAttributions(
    used.map((hit: Record<string, string>) => ({
      resourceId: hit.resourceId,
      chunkId: hit.chunkId,
      denominationId: hit.denominationId,
      contributorId: hit.contributorId,
      surface: 'AI_ANSWER' as const,
      attributedAs: hit.attributedAs,
    }))
  )
  return used
}

describe('the member reaches the library', () => {
  it('retrieves the contributed passage, with its stored credit line', async () => {
    const hits = await retrieve()
    expect(hits).toHaveLength(1)
    expect(hits[0].attributedAs).toBe(CREDIT)
    expect(hits[0].denominationId).toBe(denominationId)
    expect(hits[0].contributorId).toBe(contributorId)
  })

  it('builds a prompt block that carries the credit line', async () => {
    const hits = await retrieve()
    const block = buildKnowledgeGrounding(hits) as string
    expect(block).toContain(CREDIT)
  })
})

describe('what reaches the contributor report', () => {
  // The failure this prevents: a contributor reading "used 400 times" about a
  // sermon that was quoted twice, because every prompt counted.
  it('REGRESSION: records nothing when the answer ignored the passage', async () => {
    const hits = await retrieve()
    const used = await recordFrom(
      {
        acknowledgement: 'That sounds painful.',
        next_steps: ['Tell him how it landed.'],
      },
      hits
    )
    expect(used).toEqual([])

    const summary = await resourceAttributionSummary({ resourceId, contributorId })
    expect(summary.total).toBe(0)
    expect(summary.creditLines).toEqual([])
  })

  it('records the use when the answer credits the contributor as agreed', async () => {
    const hits = await retrieve()
    const used = await recordFrom(
      {
        acknowledgement: 'That is hard.',
        teaching: `A preacher in your fellowship put it this way, ${CREDIT}: marriage is a promise.`,
      },
      hits
    )
    expect(used).toHaveLength(1)

    const summary = await resourceAttributionSummary({ resourceId, contributorId })
    expect(summary.total).toBe(1)
    expect(summary.creditLines[0].attributedAs).toBe(CREDIT)
    expect(summary.bySurface.AI_ANSWER).toBe(1)
    expect(summary.lastUsedAt).not.toBeNull()
  })

  it('records the use when the answer quotes the passage verbatim', async () => {
    const hits = await retrieve()
    const used = await recordFrom(
      { teaching: `As one sermon has it: "${PASSAGE}"` },
      hits
    )
    expect(used).toHaveLength(1)

    const summary = await resourceAttributionSummary({ resourceId, contributorId })
    expect(summary.total).toBe(2)
  })

  // The privacy property, asserted on the live row rather than the schema:
  // nothing about the member who asked is stored beside their material.
  it('REGRESSION: stores nothing identifying the member who asked', async () => {
    const rows = (await prisma.$queryRawUnsafe(
      `SELECT * FROM resource_attribution_events WHERE "resourceId" = '${resourceId}' LIMIT 1`
    )) as Record<string, unknown>[]
    expect(rows).toHaveLength(1)
    const values = Object.values(rows[0]).map((v) => String(v))
    expect(values).not.toContain(subjectId)
    for (const key of Object.keys(rows[0])) {
      expect(key.toLowerCase()).not.toMatch(/subject|user|conversation|email|ip/)
    }
  })
})

describe('withdrawal reaches the answer path', () => {
  // A contributor who withdraws must stop being quoted immediately, without
  // anyone touching the member's settings.
  it('REGRESSION: a withdrawn resource leaves reach at once', async () => {
    expect(await retrieve()).toHaveLength(1)

    const { withdrawResource } = require('@/lib/knowledge/requests')
    const blob = {
      async putObject() {},
      async getObject() {
        return Buffer.from('')
      },
      async deleteObject() {},
    }
    const result = await withdrawResource({
      resourceId,
      reason: 'The family asked.',
      requester: 'the contributor',
      actorUserId: null,
      actor: 'CONTRIBUTOR',
      blob,
    })
    expect(result.ok).toBe(true)

    expect(await retrieve()).toEqual([])
  })
})
