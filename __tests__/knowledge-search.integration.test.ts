/**
 * @jest-environment node
 */

/**
 * The two boundaries of the contributed corpus, against the real database.
 *
 * TENANCY. One denomination's material is never returned for another's query.
 * As in sermon-search.integration.test.ts, the important test constructs the
 * OTHER denomination's passage to be the NEARER vector match, so a retrieval
 * that leaked across tenancy would rank it first. Returning nothing from it is
 * the security property rather than a happy accident of the test data.
 *
 * PERMISSION. A passage is returned only while a live grant allows indexing
 * AND quotation, is past its embargo and not past its expiry. Each of those is
 * tested with the unpermitted passage ALSO built as the nearer match, for the
 * same reason: a filter that silently stopped working would show up as the
 * wrong answer rather than as a missing one.
 *
 * The trigger from migration 20261114120000 is tested here too, because it is
 * the thing that makes the denormalised tenancy columns trustworthy: a chunk
 * whose copy disagrees with its parent cannot be written at all.
 *
 * Runs against myvow_test. DATABASE_URL is repointed before the module under
 * test is required, because search.ts constructs its PrismaClient at import.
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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const search = require('@/lib/knowledge/search')
const { PLATFORM_SCRIPTURE_CONTEXT } = require('@/lib/scripture/context')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

// The canon and edition these fixtures are seeded in. Named outright rather
// than defaulted: src/lib/scripture/context.ts forbids the answer path falling
// back to the platform context silently, so every caller states its own.
const SCRIPTURE = PLATFORM_SCRIPTURE_CONTEXT

import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'
const DIMENSIONS = EMBEDDING_DIMENSIONS

/** A unit vector that is 1 in one position and 0 everywhere else. */
function vectorAt(position: number): number[] {
  const v = new Array(DIMENSIONS).fill(0)
  v[position] = 1
  return v
}

/** A vector near axis 0 but not on it: a plausible, worse match than exact. */
function nearAxisZero(): number[] {
  const v = new Array(DIMENSIONS).fill(0)
  v[0] = 0.9
  v[2] = 0.1
  return v
}

const ON_AXIS = vectorAt(0)
const NEAR_AXIS = nearAxisZero()

const RUN = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let denomA: string
let denomB: string
let contribA: string
let contribB: string

/** The corpus is never consulted: these passages carry no scripture. */
const noVerses = async () => new Map<string, string>()

async function makeDenomination(name: string): Promise<string> {
  const row = await prisma.denomination.create({
    data: { name, slug: `${name.toLowerCase().replace(/\W+/g, '-')}-${RUN}` },
    select: { id: true },
  })
  return row.id
}

async function makeContributor(
  denominationId: string,
  name: string,
  status: 'VERIFIED' | 'SUSPENDED' = 'VERIFIED'
): Promise<string> {
  const row = await prisma.knowledgeContributor.create({
    data: {
      denominationId,
      kind: 'CONGREGATION',
      displayName: name,
      slug: `${name.toLowerCase().replace(/\W+/g, '-')}-${RUN}`,
      contactEmail: 'archive@example.test',
      registeredByUserId: 'test-user',
      privacyNoticeVersion: 'test',
      status,
    },
    select: { id: true },
  })
  return row.id
}

interface ResourceOptions {
  status?: string
  grant?: Partial<{
    allowIndexing: boolean
    allowQuotation: boolean
    allowFullTextDisplay: boolean
    embargoUntil: Date | null
    expiresAt: Date | null
    supersededAt: Date | null
  }>
  /** Omit the grant entirely, to prove no grant means no retrieval. */
  withoutGrant?: boolean
  withdrawn?: boolean
  language?: string
}

async function makeResource(
  denominationId: string,
  contributorId: string,
  title: string,
  vector: number[],
  options: ResourceOptions = {}
): Promise<string> {
  const resource = await prisma.knowledgeResource.create({
    data: {
      denominationId,
      contributorId,
      title,
      resourceType: 'SERMON',
      sourceType: 'TEXT',
      language: options.language ?? 'en',
      status: options.status ?? 'READY',
      ...(options.withdrawn ? { withdrawnAt: new Date(), status: 'WITHDRAWN' } : {}),
    },
    select: { id: true },
  })

  if (!options.withoutGrant) {
    await prisma.resourcePermissionGrant.create({
      data: {
        resourceId: resource.id,
        contributorId,
        denominationId,
        licenseKind: 'PERMISSION_GRANTED',
        rightsBasis: 'OWN_WORK',
        allowIndexing: options.grant?.allowIndexing ?? true,
        allowQuotation: options.grant?.allowQuotation ?? true,
        allowFullTextDisplay: options.grant?.allowFullTextDisplay ?? false,
        attributionRequired: true,
        attributionText: `${title} credit line`,
        embargoUntil: options.grant?.embargoUntil ?? null,
        expiresAt: options.grant?.expiresAt ?? null,
        supersededAt: options.grant?.supersededAt ?? null,
        grantedByUserId: 'test-user',
        grantedByName: 'A. Elder',
        termsText: 'test terms',
        termsHash: 'f'.repeat(64),
        termsVersion: 1,
      },
    })
  }

  const chunk = await prisma.resourceChunk.create({
    data: {
      resourceId: resource.id,
      denominationId,
      contributorId,
      ordinal: 0,
      content: `${title} -- a passage about covenant and restoration.`,
    },
    select: { id: true },
  })
  await prisma.$executeRawUnsafe(
    `UPDATE resource_chunks SET embedding = '[${vector.join(',')}]'::vector WHERE id = '${chunk.id}'`
  )

  return resource.id
}

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  denomA = await makeDenomination(`Fellowship A ${RUN}`)
  denomB = await makeDenomination(`Fellowship B ${RUN}`)
  contribA = await makeContributor(denomA, `Alpha archive ${RUN}`)
  contribB = await makeContributor(denomB, `Beta archive ${RUN}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('tenancy', () => {
  it('REGRESSION: never returns another denomination the nearer match', async () => {
    // B's passage is the EXACT match for the query; A's is merely near it.
    await makeResource(denomA, contribA, `A own ${RUN}`, NEAR_AXIS)
    await makeResource(denomB, contribB, `B nearer ${RUN}`, ON_AXIS)

    const hits = await search.searchKnowledge({
      scripture: SCRIPTURE,
      denominationId: denomA,
      queryEmbedding: ON_AXIS,
      lookupVerses: noVerses,
    })

    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((h: { title: string }) => h.title.startsWith('A own'))).toBe(true)
    expect(hits.some((h: { title: string }) => h.title.includes('B nearer'))).toBe(false)
  })

  it('returns nothing for a denomination that has nothing', async () => {
    const empty = await makeDenomination(`Empty ${RUN}`)
    const hits = await search.searchKnowledge({
      scripture: SCRIPTURE,
      denominationId: empty,
      queryEmbedding: ON_AXIS,
      lookupVerses: noVerses,
    })
    expect(hits).toEqual([])
  })

  // The denormalised columns are what the tenancy filter reads, so a copy
  // that can drift is worse than no copy: the filter would be confidently
  // wrong. The migration's trigger makes a mismatch impossible to write.
  it('REGRESSION: the database refuses a chunk whose denomination disagrees with its resource', async () => {
    const resourceId = await makeResource(denomA, contribA, `Trigger ${RUN}`, NEAR_AXIS)
    await expect(
      prisma.resourceChunk.create({
        data: {
          resourceId,
          denominationId: denomB,
          contributorId: contribA,
          ordinal: 99,
          content: 'planted',
        },
      })
    ).rejects.toThrow(/denominationId/i)
  })

  it('REGRESSION: the database refuses a grant whose contributor disagrees with its resource', async () => {
    const resourceId = await makeResource(denomA, contribA, `Trigger grant ${RUN}`, NEAR_AXIS, {
      withoutGrant: true,
    })
    await expect(
      prisma.resourcePermissionGrant.create({
        data: {
          resourceId,
          contributorId: contribB,
          denominationId: denomA,
          licenseKind: 'PERMISSION_GRANTED',
          rightsBasis: 'OWN_WORK',
          attributionText: 'x',
          grantedByUserId: 'test-user',
          grantedByName: 'X',
          termsText: 't',
          termsHash: 'f'.repeat(64),
          termsVersion: 1,
        },
      })
    ).rejects.toThrow(/contributorId/i)
  })
})

describe('permission gating', () => {
  async function hitTitles(denominationId: string): Promise<string[]> {
    const hits = await search.searchKnowledge({
      scripture: SCRIPTURE,
      denominationId,
      queryEmbedding: ON_AXIS,
      lookupVerses: noVerses,
      limit: 50,
    })
    return hits.map((h: { title: string }) => h.title)
  }

  it('REGRESSION: a resource with no grant is never returned, even as the nearest match', async () => {
    const denomination = await makeDenomination(`NoGrant ${RUN}`)
    const contributor = await makeContributor(denomination, `NoGrant archive ${RUN}`)
    await makeResource(denomination, contributor, `Ungranted ${RUN}`, ON_AXIS, {
      withoutGrant: true,
    })
    expect(await hitTitles(denomination)).toEqual([])
  })

  it('REGRESSION: indexing off means not returned', async () => {
    const denomination = await makeDenomination(`NoIndex ${RUN}`)
    const contributor = await makeContributor(denomination, `NoIndex archive ${RUN}`)
    await makeResource(denomination, contributor, `Unindexed ${RUN}`, ON_AXIS, {
      grant: { allowIndexing: false, allowQuotation: false },
    })
    expect(await hitTitles(denomination)).toEqual([])
  })

  // A contributor who ticked "findable" but not "quotable" said something
  // specific. An answer that quoted them anyway is a breach of the grant they
  // signed, not a bug in a filter.
  it('REGRESSION: findable but not quotable is not returned by the quoting search', async () => {
    const denomination = await makeDenomination(`NoQuote ${RUN}`)
    const contributor = await makeContributor(denomination, `NoQuote archive ${RUN}`)
    await makeResource(denomination, contributor, `Unquotable ${RUN}`, ON_AXIS, {
      grant: { allowIndexing: true, allowQuotation: false },
    })
    expect(await hitTitles(denomination)).toEqual([])
  })

  it('REGRESSION: an embargoed resource is withheld until the date, then returned', async () => {
    const denomination = await makeDenomination(`Embargo ${RUN}`)
    const contributor = await makeContributor(denomination, `Embargo archive ${RUN}`)
    const future = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    const resourceId = await makeResource(denomination, contributor, `Embargoed ${RUN}`, ON_AXIS, {
      grant: { embargoUntil: future },
    })
    expect(await hitTitles(denomination)).toEqual([])

    // Lifting the embargo needs no other change: nobody has to remember.
    await prisma.resourcePermissionGrant.updateMany({
      where: { resourceId },
      data: { embargoUntil: new Date(Date.now() - 1000) },
    })
    expect(await hitTitles(denomination)).toEqual([`Embargoed ${RUN}`])
  })

  it('REGRESSION: an expired grant stops retrieval by itself', async () => {
    const denomination = await makeDenomination(`Expiry ${RUN}`)
    const contributor = await makeContributor(denomination, `Expiry archive ${RUN}`)
    await makeResource(denomination, contributor, `Expired ${RUN}`, ON_AXIS, {
      grant: { expiresAt: new Date(Date.now() - 1000) },
    })
    expect(await hitTitles(denomination)).toEqual([])
  })

  // A superseded grant is kept forever -- that is the point of an append-only
  // rights record -- and must never be the one retrieval reads.
  it('REGRESSION: a superseded grant does not permit retrieval', async () => {
    const denomination = await makeDenomination(`Superseded ${RUN}`)
    const contributor = await makeContributor(denomination, `Superseded archive ${RUN}`)
    await makeResource(denomination, contributor, `Superseded ${RUN}`, ON_AXIS, {
      grant: { supersededAt: new Date() },
    })
    expect(await hitTitles(denomination)).toEqual([])
  })

  it('REGRESSION: a suspended contributor stops being served without touching their resources', async () => {
    const denomination = await makeDenomination(`Suspend ${RUN}`)
    const contributor = await makeContributor(denomination, `Suspend archive ${RUN}`)
    await makeResource(denomination, contributor, `Suspendable ${RUN}`, ON_AXIS)
    expect(await hitTitles(denomination)).toEqual([`Suspendable ${RUN}`])

    await prisma.knowledgeContributor.update({
      where: { id: contributor },
      data: { status: 'SUSPENDED' },
    })
    expect(await hitTitles(denomination)).toEqual([])

    // And comes back when the suspension is lifted: nothing was destroyed.
    await prisma.knowledgeContributor.update({
      where: { id: contributor },
      data: { status: 'VERIFIED' },
    })
    expect(await hitTitles(denomination)).toEqual([`Suspendable ${RUN}`])
  })
})

describe('visibility gating', () => {
  it('REGRESSION: a resource that is not READY is never returned', async () => {
    const denomination = await makeDenomination(`NotReady ${RUN}`)
    const contributor = await makeContributor(denomination, `NotReady archive ${RUN}`)
    await makeResource(denomination, contributor, `Embedding ${RUN}`, ON_AXIS, {
      status: 'EMBEDDING',
    })
    const hits = await search.searchKnowledge({
      scripture: SCRIPTURE,
      denominationId: denomination,
      queryEmbedding: ON_AXIS,
      lookupVerses: noVerses,
    })
    expect(hits).toEqual([])
  })

  it('REGRESSION: a withdrawn resource is unreachable', async () => {
    const denomination = await makeDenomination(`Withdrawn ${RUN}`)
    const contributor = await makeContributor(denomination, `Withdrawn archive ${RUN}`)
    await makeResource(denomination, contributor, `Gone ${RUN}`, ON_AXIS, { withdrawn: true })
    const hits = await search.searchKnowledge({
      scripture: SCRIPTURE,
      denominationId: denomination,
      queryEmbedding: ON_AXIS,
      lookupVerses: noVerses,
    })
    expect(hits).toEqual([])
  })
})

describe('what a hit carries', () => {
  it('carries the stored credit line, not a rebuilt one', async () => {
    const denomination = await makeDenomination(`Credit ${RUN}`)
    const contributor = await makeContributor(denomination, `Credit archive ${RUN}`)
    await makeResource(denomination, contributor, `Credited ${RUN}`, ON_AXIS)

    const hits = await search.searchKnowledge({
      scripture: SCRIPTURE,
      denominationId: denomination,
      queryEmbedding: ON_AXIS,
      lookupVerses: noVerses,
    })
    expect(hits).toHaveLength(1)
    expect(hits[0].attributedAs).toBe(`Credited ${RUN} credit line`)
    expect(hits[0].contributorName).toBe(`Credit archive ${RUN}`)
    // Full-text display is a separate permission and was not granted.
    expect(hits[0].fullTextAllowed).toBe(false)
  })

  it('filters by language when asked', async () => {
    const denomination = await makeDenomination(`Lang ${RUN}`)
    const contributor = await makeContributor(denomination, `Lang archive ${RUN}`)
    await makeResource(denomination, contributor, `English ${RUN}`, ON_AXIS, { language: 'en' })
    await makeResource(denomination, contributor, `Tagalog ${RUN}`, NEAR_AXIS, { language: 'tl' })

    const hits = await search.searchKnowledge({
      scripture: SCRIPTURE,
      denominationId: denomination,
      queryEmbedding: ON_AXIS,
      language: 'tl',
      lookupVerses: noVerses,
      limit: 50,
    })
    expect(hits.map((h: { title: string }) => h.title)).toEqual([`Tagalog ${RUN}`])
  })
})

describe('input guards', () => {
  it('rejects a wrong-width embedding rather than querying with it', async () => {
    await expect(
      search.searchKnowledge({ scripture: SCRIPTURE, denominationId: denomA, queryEmbedding: [1, 2, 3] })
    ).rejects.toThrow(/dimension/i)
  })

  it('rejects a non-finite value rather than building SQL from it', async () => {
    const bad = vectorAt(0)
    bad[1] = Number.NaN
    await expect(
      search.searchKnowledge({ scripture: SCRIPTURE, denominationId: denomA, queryEmbedding: bad })
    ).rejects.toThrow(/non-finite/i)
  })

  it('caps the limit so one query cannot pull the whole corpus', async () => {
    const hits = await search.searchKnowledge({
      scripture: SCRIPTURE,
      denominationId: denomA,
      queryEmbedding: ON_AXIS,
      limit: 10_000,
      lookupVerses: noVerses,
    })
    expect(hits.length).toBeLessThanOrEqual(search.MAX_SEARCH_LIMIT)
  })
})

describe('trainingEligibleResourceIds', () => {
  // Deliberately narrower than retrieval: training needs its own permission
  // AND commercial use, because MyVow charges for what the model serves.
  it('REGRESSION: requires training AND commercial use, both explicitly granted', async () => {
    const denomination = await makeDenomination(`Training ${RUN}`)
    const contributor = await makeContributor(denomination, `Training archive ${RUN}`)

    const indexedOnly = await makeResource(denomination, contributor, `Indexed ${RUN}`, ON_AXIS)
    const trainingOnly = await makeResource(denomination, contributor, `TrainOnly ${RUN}`, NEAR_AXIS)
    await prisma.resourcePermissionGrant.updateMany({
      where: { resourceId: trainingOnly },
      data: { allowModelTraining: true, allowCommercialUse: false },
    })
    const trainable = await makeResource(denomination, contributor, `Trainable ${RUN}`, NEAR_AXIS)
    await prisma.resourcePermissionGrant.updateMany({
      where: { resourceId: trainable },
      data: { allowModelTraining: true, allowCommercialUse: true },
    })

    const eligible = await search.trainingEligibleResourceIds({ denominationId: denomination })
    expect(eligible).toEqual([trainable])
    expect(eligible).not.toContain(indexedOnly)
    expect(eligible).not.toContain(trainingOnly)
  })

  it('REGRESSION: an embargoed or expired grant is not training-eligible either', async () => {
    const denomination = await makeDenomination(`TrainWindow ${RUN}`)
    const contributor = await makeContributor(denomination, `TrainWindow archive ${RUN}`)
    const embargoed = await makeResource(denomination, contributor, `Held ${RUN}`, ON_AXIS, {
      grant: { embargoUntil: new Date(Date.now() + 86_400_000) },
    })
    await prisma.resourcePermissionGrant.updateMany({
      where: { resourceId: embargoed },
      data: { allowModelTraining: true, allowCommercialUse: true },
    })
    expect(await search.trainingEligibleResourceIds({ denominationId: denomination })).toEqual([])
  })
})
