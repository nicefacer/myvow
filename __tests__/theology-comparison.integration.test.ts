/**
 * @jest-environment node
 */

/**
 * The comparison engine against a real database.
 *
 * The comparison engine is the one subsystem in this codebase that reads
 * ACROSS tenants on purpose. Everything else keeps a church's material inside
 * that church by construction; this reads other organisations' material by
 * design, and the ONLY thing standing between "a research instrument" and "a
 * cross-church leak" is the visibility predicate.
 *
 * So the important test here is the mirror image of the one in
 * sermon-search.integration.test.ts: church B's TENANT passage is constructed
 * to be the NEAREST vector match to church A's query. A leak would rank it
 * first and unmistakably. Returning nothing from it is the security property;
 * returning B's SHARED_RESEARCH passage in the same query proves the engine is
 * still doing its job rather than passing by being broken.
 *
 * Runs against myvow_test. DATABASE_URL is repointed before the modules under
 * test are required, because they construct a PrismaClient at import.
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
const theologySearch = require('@/lib/theology/search')
const theologyQuestions = require('@/lib/theology/questions')
const theologySources = require('@/lib/theology/sources')
const theologyComparison = require('@/lib/theology/comparison')
const theologyIndexing = require('@/lib/theology/indexing')
const { PLATFORM_SCRIPTURE_CONTEXT } = require('@/lib/scripture/context')
const { ownerForChurch } = require('@/lib/knowledge/owner')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

// The canon and edition these fixtures are seeded in. Named outright rather
// than defaulted: src/lib/scripture/context.ts forbids the answer path falling
// back to the platform context silently, so every caller states its own.
const SCRIPTURE = PLATFORM_SCRIPTURE_CONTEXT

import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'
import { resolveComparisonScope } from '@/lib/theology/visibility'
import type { BriefPassage } from '@/lib/theology/types'

const DIMENSIONS = EMBEDDING_DIMENSIONS

/** A unit vector that is 1 in one position and 0 everywhere else. */
function vectorAt(position: number): number[] {
  const v = new Array(DIMENSIONS).fill(0)
  v[position] = 1
  return v
}

function toSqlVector(v: number[]): string {
  return `[${v.join(',')}]`
}

// Church A's own material sits on axis 0. Everything belonging to church B
// sits on axis 1, so a query along axis 1 is an exact match for B's rows and
// orthogonal to A's. Any leak is therefore the top hit rather than a tail one.
const A_VECTOR = vectorAt(0)
const B_VECTOR = vectorAt(1)

/** The World English Bible text, exactly. Used to prove the corpus is served. */
const MATTHEW_19_9 =
  'I tell you that whoever puts away his wife, except for sexual immorality, and marries another, commits adultery; and he who marries her when she is put away commits adultery.'

function unique(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

let churchAId: string
let churchBId: string
let traditionId: string
let orgAId: string
let orgBId: string
let aTenantSourceId: string
let bTenantSourceId: string
let bSharedSourceId: string
let bPublicSourceId: string
let bPrivateSourceId: string

async function makeChurch(name: string): Promise<string> {
  const church = await prisma.church.create({
    data: { name, slug: unique(name.toLowerCase().replace(/\W+/g, '-')) },
    select: { id: true },
  })
  return church.id
}

/**
 * An institutional source with one embedded passage.
 *
 * `visibility` is passed explicitly and then asserted to have been written, so
 * a test that thinks it created a TENANT source cannot silently be testing a
 * SHARED_RESEARCH one. The passage's own visibility column is set by a
 * database trigger from the source, which is itself worth proving.
 */
async function makeSource(input: {
  organisationId: string
  churchId: string | null
  visibility: 'PRIVATE' | 'TENANT' | 'SHARED_RESEARCH' | 'PUBLIC'
  title: string
  author: string
  vector: number[]
  status?: 'DRAFT' | 'READY'
}): Promise<string> {
  const attested = input.visibility === 'SHARED_RESEARCH' || input.visibility === 'PUBLIC'
  const source = await prisma.theologicalSource.create({
    data: {
      organisationId: input.organisationId,
      churchId: input.churchId,
      traditionId,
      kind: 'LECTURE',
      status: input.status ?? 'READY',
      visibility: input.visibility,
      title: input.title,
      author: input.author,
      rightsAttestedByUserId: attested ? 'test-admin' : null,
      rightsAttestedAt: attested ? new Date() : null,
    },
    select: { id: true },
  })

  const passage = await prisma.sourcePassage.create({
    data: {
      sourceId: source.id,
      // Deliberately written WRONG here -- PRIVATE for every passage -- so the
      // trigger that syncs it from the source is what makes the test pass. If
      // the trigger is ever dropped, every query below returns nothing and the
      // suite fails loudly rather than quietly trusting the write path.
      visibility: 'PRIVATE',
      churchId: null,
      ordinal: 0,
      content: `${input.title}: a passage on divorce, remarriage and the exception clause.`,
      locator: 'section 1',
    },
    select: { id: true },
  })

  await prisma.$executeRawUnsafe(
    `UPDATE source_passages SET embedding = '${toSqlVector(input.vector)}'::vector WHERE id = '${passage.id}'`
  )

  return source.id
}

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  churchAId = await makeChurch('Alpha Chapel')
  churchBId = await makeChurch('Beta Chapel')

  const tradition = await prisma.theologicalTradition.create({
    data: { slug: unique('restoration'), name: 'Churches of Christ', family: 'Restoration Movement' },
    select: { id: true },
  })
  traditionId = tradition.id

  orgAId = (await theologySources.ensureChurchOrganisation({ churchId: churchAId, traditionId })).id
  orgBId = (await theologySources.ensureChurchOrganisation({ churchId: churchBId, traditionId })).id

  aTenantSourceId = await makeSource({
    organisationId: orgAId,
    churchId: churchAId,
    visibility: 'TENANT',
    title: 'Alpha lecture',
    author: 'A. Preacher',
    vector: A_VECTOR,
  })
  bTenantSourceId = await makeSource({
    organisationId: orgBId,
    churchId: churchBId,
    visibility: 'TENANT',
    title: 'Beta private lecture',
    author: 'B. Preacher',
    vector: B_VECTOR,
  })
  bSharedSourceId = await makeSource({
    organisationId: orgBId,
    churchId: churchBId,
    visibility: 'SHARED_RESEARCH',
    title: 'Beta shared lecture',
    author: 'B. Lecturer',
    vector: B_VECTOR,
  })
  bPublicSourceId = await makeSource({
    organisationId: orgBId,
    churchId: churchBId,
    visibility: 'PUBLIC',
    title: 'Beta public article',
    author: 'B. Author',
    vector: B_VECTOR,
  })
  bPrivateSourceId = await makeSource({
    organisationId: orgBId,
    churchId: churchBId,
    visibility: 'PRIVATE',
    title: 'Beta draft notes',
    author: 'B. Preacher',
    vector: B_VECTOR,
  })
}, 120000)

afterAll(async () => {
  await prisma.$disconnect()
})

const scopeFor = (churchIds: string[], ownOnly = false) =>
  resolveComparisonScope({
    signedIn: true,
    churchIds,
    churchScopes: ownOnly ? Object.fromEntries(churchIds.map((id) => [id, 'OWN_ONLY'])) : {},
  })

const ids = (hits: BriefPassage[]) => hits.map((h) => h.sourceId)

describe('the passage trigger', () => {
  it('syncs a passage\'s visibility from its source rather than trusting the writer', async () => {
    // Every passage above was inserted claiming PRIVATE and no church. The
    // filter is applied to the passage row, so that claim being overwritten is
    // what makes the whole retrieval path safe to write as a single predicate.
    const rows = await prisma.sourcePassage.findMany({
      where: { sourceId: { in: [aTenantSourceId, bSharedSourceId] } },
      select: { sourceId: true, visibility: true, churchId: true },
      orderBy: { sourceId: 'asc' },
    })
    const bySource = new Map(rows.map((r: { sourceId: string; visibility: string; churchId: string | null }) => [r.sourceId, r]))
    expect(bySource.get(aTenantSourceId)).toMatchObject({ visibility: 'TENANT', churchId: churchAId })
    expect(bySource.get(bSharedSourceId)).toMatchObject({
      visibility: 'SHARED_RESEARCH',
      churchId: churchBId,
    })
  })

  it('refuses a passage attached to a sermon-backed source', async () => {
    // A published sermon's text lives in document_chunks and nowhere else, so a
    // second copy cannot be created for a takedown to miss.
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId: churchAId,
        ownerId: await ownerForChurch(churchAId),
        title: 'A published sermon',
        author: 'A. Preacher',
        sourceType: 'TEXT',
        status: 'READY',
      },
      select: { id: true },
    })
    const { sourceId } = await theologySources.publishSermon({
      churchId: churchAId,
      sermonId: sermon.id,
      visibility: 'TENANT',
    })

    await expect(
      prisma.sourcePassage.create({
        data: { sourceId, visibility: 'TENANT', churchId: churchAId, ordinal: 0, content: 'copy' },
      })
    ).rejects.toThrow(/document_chunks/)
  })
})

describe('tenancy', () => {
  // THE test. Every one of church B's rows is an exact match for this query
  // and church A's is orthogonal to it, so a leak ranks B's TENANT and PRIVATE
  // material first and unmistakably.
  it("REGRESSION: never returns another church's tenant-only or private material, even as the nearest match", async () => {
    const hits = await theologySearch.searchComparableSources({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId]),
      queryEmbedding: B_VECTOR,
      limit: 20,
    })

    expect(ids(hits)).not.toContain(bTenantSourceId)
    expect(ids(hits)).not.toContain(bPrivateSourceId)
  })

  it('does return what church B published for research, which is the point of the engine', async () => {
    const hits = await theologySearch.searchComparableSources({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId]),
      queryEmbedding: B_VECTOR,
      limit: 20,
    })

    expect(ids(hits)).toContain(bSharedSourceId)
    expect(ids(hits)).toContain(bPublicSourceId)
    // Attributed, always: an unattributed cross-tenant passage is exactly what
    // a church has a complaint about.
    const shared = hits.find((h: BriefPassage) => h.sourceId === bSharedSourceId)
    expect(shared?.author).toBe('B. Lecturer')
    expect(shared?.organisationName).toBe('Beta Chapel')
    expect(shared?.traditionName).toBe('Churches of Christ')
    expect(shared?.isOwnChurch).toBe(false)
  })

  it("returns a church's own tenant material to its own members", async () => {
    const hits = await theologySearch.searchComparableSources({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId]),
      queryEmbedding: A_VECTOR,
      limit: 20,
    })
    const own = hits.find((h: BriefPassage) => h.sourceId === aTenantSourceId)
    expect(own).toBeDefined()
    expect(own?.isOwnChurch).toBe(true)
  })

  it('REGRESSION: returns nothing but public material to a signed-out reader', async () => {
    const hits = await theologySearch.searchComparableSources({
      scripture: SCRIPTURE,
      scope: resolveComparisonScope({ signedIn: false, churchIds: [] }),
      queryEmbedding: B_VECTOR,
      limit: 20,
    })

    // Asserted as a property, not as an exact set. The integration suites
    // share myvow_test and deliberately do not tear their rows down (see
    // maxWorkers in jest.config.js), so an earlier run's PUBLIC source is
    // legitimately in this result and an exact-equality assertion would fail
    // on the second run against the same database.
    expect(ids(hits)).toContain(bPublicSourceId)
    expect(ids(hits)).not.toContain(bSharedSourceId)
    expect(ids(hits)).not.toContain(bTenantSourceId)
    expect(ids(hits)).not.toContain(bPrivateSourceId)
    expect(ids(hits)).not.toContain(aTenantSourceId)

    const returned = await prisma.theologicalSource.findMany({
      where: { id: { in: ids(hits) } },
      select: { visibility: true },
    })
    expect(returned.every((r: { visibility: string }) => r.visibility === 'PUBLIC')).toBe(true)
  })

  it('REGRESSION: honours a church that asked to stay inside its own material', async () => {
    const hits = await theologySearch.searchComparableSources({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId], true),
      queryEmbedding: B_VECTOR,
      limit: 20,
    })
    // B's rows are the nearest matches and every one of them is refused,
    // including the public one: "only our own teaching" would be a strange
    // promise to keep for one band and break for another.
    expect(hits.every((h: BriefPassage) => h.isOwnChurch)).toBe(true)
  })
})

describe('status gating', () => {
  it('REGRESSION: excludes a source that is not READY', async () => {
    // A source still being indexed would be visible and return a fragment of
    // itself, which is worse than being absent.
    await prisma.theologicalSource.update({
      where: { id: bSharedSourceId },
      data: { status: 'DRAFT' },
    })
    try {
      const hits = await theologySearch.searchComparableSources({
        scripture: SCRIPTURE,
        scope: scopeFor([churchAId]),
        queryEmbedding: B_VECTOR,
        limit: 20,
      })
      expect(ids(hits)).not.toContain(bSharedSourceId)
    } finally {
      await prisma.theologicalSource.update({
        where: { id: bSharedSourceId },
        data: { status: 'READY' },
      })
    }
  })

  it('REGRESSION: a withdrawal removes the source from retrieval and deletes its passages', async () => {
    const doomedId = await makeSource({
      organisationId: orgBId,
      churchId: churchBId,
      visibility: 'SHARED_RESEARCH',
      title: 'Beta withdrawn lecture',
      author: 'B. Lecturer',
      vector: B_VECTOR,
    })

    await theologySources.withdrawSource({
      sourceId: doomedId,
      churchId: churchBId,
      reason: 'Rights holder objected.',
    })

    const hits = await theologySearch.searchComparableSources({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId]),
      queryEmbedding: B_VECTOR,
      limit: 20,
    })
    expect(ids(hits)).not.toContain(doomedId)

    // Tombstone semantics: the row and its reason survive, the content does
    // not. Hiding the source while its passages stayed indexed would leave the
    // expression reachable by a query that forgot one clause.
    const remaining = await prisma.sourcePassage.count({ where: { sourceId: doomedId } })
    expect(remaining).toBe(0)
    const row = await prisma.theologicalSource.findUnique({
      where: { id: doomedId },
      select: { withdrawnAt: true, withdrawnReason: true, status: true },
    })
    expect(row?.status).toBe('WITHDRAWN')
    expect(row?.withdrawnReason).toBe('Rights holder objected.')
  })

  it('narrowing a source takes its passages with it, in the same statement', async () => {
    await theologySources.setSourceVisibility({
      sourceId: bSharedSourceId,
      churchId: churchBId,
      visibility: 'TENANT',
    })
    try {
      const hits = await theologySearch.searchComparableSources({
        scripture: SCRIPTURE,
        scope: scopeFor([churchAId]),
        queryEmbedding: B_VECTOR,
        limit: 20,
      })
      expect(ids(hits)).not.toContain(bSharedSourceId)

      const passage = await prisma.sourcePassage.findFirst({
        where: { sourceId: bSharedSourceId },
        select: { visibility: true },
      })
      expect(passage?.visibility).toBe('TENANT')
    } finally {
      await theologySources.setSourceVisibility({
        sourceId: bSharedSourceId,
        churchId: churchBId,
        visibility: 'SHARED_RESEARCH',
        rightsAttestedByUserId: 'test-admin',
      })
    }
  })
})

describe('publishing a sermon', () => {
  it('refuses to publish outside the tenant without a rights confirmation', async () => {
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId: churchAId,
        ownerId: await ownerForChurch(churchAId),
        title: 'Unattested sermon',
        author: 'A. Preacher',
        sourceType: 'TEXT',
        status: 'READY',
      },
      select: { id: true },
    })

    await expect(
      theologySources.publishSermon({
        churchId: churchAId,
        sermonId: sermon.id,
        visibility: 'SHARED_RESEARCH',
      })
    ).rejects.toThrow(/rights confirmation/i)
  })

  it('refuses to publish a sermon with no preacher recorded', async () => {
    // Requirement 4 of a brief rests on an author's name. An unattributable
    // source in a comparison is the thing this feature exists to replace.
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId: churchAId,
        ownerId: await ownerForChurch(churchAId),
        title: 'Anonymous sermon',
        sourceType: 'TEXT',
        status: 'READY',
      },
      select: { id: true },
    })
    await expect(
      theologySources.publishSermon({
        churchId: churchAId,
        sermonId: sermon.id,
        visibility: 'TENANT',
      })
    ).rejects.toThrow(/who preached/i)
  })

  it('refuses to publish another church\'s sermon', async () => {
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId: churchBId,
        ownerId: await ownerForChurch(churchBId),
        title: 'Beta sermon',
        author: 'B. Preacher',
        sourceType: 'TEXT',
        status: 'READY',
      },
      select: { id: true },
    })
    await expect(
      theologySources.publishSermon({
        churchId: churchAId,
        sermonId: sermon.id,
        visibility: 'TENANT',
      })
    ).rejects.toThrow(/does not belong/i)
  })

  it('makes a published sermon retrievable through its chunks, not a copy', async () => {
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId: churchBId,
        ownerId: await ownerForChurch(churchBId),
        title: 'Beta shared sermon',
        author: 'B. Preacher',
        sourceType: 'TEXT',
        status: 'READY',
      },
      select: { id: true },
    })
    const chunk = await prisma.documentChunk.create({
      data: {
        documentId: sermon.id,
        churchId: churchBId,
        ownerId: await ownerForChurch(churchBId),
        ordinal: 0,
        content: 'A passage on divorce, remarriage and the exception clause.',
      },
      select: { id: true },
    })
    await prisma.$executeRawUnsafe(
      `UPDATE document_chunks SET embedding = '${toSqlVector(B_VECTOR)}'::vector WHERE id = '${chunk.id}'`
    )

    const { sourceId } = await theologySources.publishSermon({
      churchId: churchBId,
      sermonId: sermon.id,
      visibility: 'SHARED_RESEARCH',
      rightsAttestedByUserId: 'test-admin',
    })

    const hits = await theologySearch.searchComparableSources({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId]),
      queryEmbedding: B_VECTOR,
      limit: 20,
    })
    expect(ids(hits)).toContain(sourceId)

    // No copy was made. This is what keeps the existing takedown path correct.
    expect(await prisma.sourcePassage.count({ where: { sourceId } })).toBe(0)
  })

  it('REGRESSION: a sermon takedown withdraws the published source with it', async () => {
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId: churchBId,
        ownerId: await ownerForChurch(churchBId),
        title: 'Beta sermon to be taken down',
        author: 'B. Preacher',
        sourceType: 'TEXT',
        status: 'READY',
      },
      select: { id: true },
    })
    const { sourceId } = await theologySources.publishSermon({
      churchId: churchBId,
      sermonId: sermon.id,
      visibility: 'SHARED_RESEARCH',
      rightsAttestedByUserId: 'test-admin',
    })

    await theologySources.withdrawSourcesForSermon({
      sermonId: sermon.id,
      reason: 'Underlying sermon taken down.',
    })

    const row = await prisma.theologicalSource.findUnique({
      where: { id: sourceId },
      select: { status: true, withdrawnAt: true, withdrawnReason: true },
    })
    expect(row?.status).toBe('WITHDRAWN')
    expect(row?.withdrawnAt).not.toBeNull()
    expect(row?.withdrawnReason).toContain('taken down')
  })
})

describe('the brief', () => {
  let questionId: string
  let exceptionPositionId: string

  beforeAll(async () => {
    const question = await prisma.theologicalQuestion.create({
      data: {
        slug: unique('divorce-and-remarriage'),
        title: 'What is the biblical position on divorce and remarriage?',
        summary: 'A subject on which faithful people have long read the same texts differently.',
        visibility: 'SHARED_RESEARCH',
        status: 'PUBLISHED',
        sharedConvictions: ['Marriage is instituted by God.'],
        openDisagreements: ['Whether the exception clause permits remarriage.'],
        anchorCitations: ['Matthew 19:9'],
      },
      select: { id: true },
    })
    questionId = question.id

    // The verse the whole question turns on, in the corpus. Seeded here so the
    // scripture assertions below test both halves of the rule: the corpus
    // wording IS served, and the curator's wording is NOT.
    await prisma.scriptureVerse.upsert({
      where: {
        translation_book_chapter_verse: {
          translation: 'WEB',
          book: 'Matthew',
          chapter: 19,
          verse: 9,
        },
      },
      create: {
        translation: 'WEB',
        book: 'Matthew',
        chapter: 19,
        verse: 9,
        text: MATTHEW_19_9,
        licenseNote: 'World English Bible, public domain',
      },
      update: {},
    })

    const exception = await prisma.theologicalPosition.create({
      data: {
        questionId,
        slug: 'exception-clause',
        label: 'Exception clause',
        claim: 'Sexual immorality is a ground, and the innocent party may remarry.',
        traditionId,
        sortOrder: 0,
      },
      select: { id: true },
    })
    exceptionPositionId = exception.id

    const permanence = await prisma.theologicalPosition.create({
      data: {
        questionId,
        slug: 'permanence',
        label: 'Permanence',
        claim: 'Remarriage after divorce is adultery in every case.',
        sortOrder: 1,
      },
      select: { id: true },
    })

    // A holder in church B's SHARED_RESEARCH lecture: reachable by church A.
    const reachable = await prisma.positionHolder.create({
      data: {
        positionId: exceptionPositionId,
        sourceId: bSharedSourceId,
        holderName: 'B. Lecturer',
        holderRole: 'Lecturer',
        organisationId: orgBId,
        traditionId,
        stanceNote: 'Holds it as a permissible reading.',
      },
      select: { id: true },
    })

    // A holder in church B's TENANT lecture: NOT reachable by church A. The
    // position must survive with no holder rather than borrowing this one.
    const unreachable = await prisma.positionHolder.create({
      data: {
        positionId: permanence.id,
        sourceId: bTenantSourceId,
        holderName: 'B. Preacher',
        organisationId: orgBId,
      },
      select: { id: true },
    })

    await prisma.positionEvidence.createMany({
      data: [
        {
          positionId: exceptionPositionId,
          kind: 'SCRIPTURE',
          citations: ['Matthew 19:9'],
          // A curator's remembered wording. It must never reach a reader.
          argument: 'Whoever divorces for any reason and remarries commits adultery.',
          sortOrder: 0,
        },
        {
          positionId: exceptionPositionId,
          holderId: reachable.id,
          kind: 'INTERPRETATION',
          citations: ['Matthew 19:9'],
          argument: 'Naming the exception permits what it excepts.',
          sortOrder: 1,
        },
        {
          positionId: permanence.id,
          holderId: unreachable.id,
          kind: 'INTERPRETATION',
          citations: ['Matthew 19:9'],
          argument: 'The exception permits separation, not remarriage.',
          sortOrder: 0,
        },
      ],
    })
  }, 60000)

  it('sets out every curated position, with the reachable holders named', async () => {
    const loaded = await theologyQuestions.loadQuestionBrief(questionId, scopeFor([churchAId]))
    expect(loaded.positions.map((p: { label: string }) => p.label)).toEqual([
      'Exception clause',
      'Permanence',
    ])

    const exception = loaded.positions[0]
    expect(exception.holders.map((h: { name: string }) => h.name)).toEqual(['B. Lecturer'])
    expect(exception.holders[0].organisation.traditionName).toBe('Churches of Christ')
  })

  it('REGRESSION: drops a holder whose evidencing source is out of scope, and the position keeps no attribution', async () => {
    // An attribution a reader cannot go and check is the thing this feature
    // was built to stop producing.
    const loaded = await theologyQuestions.loadQuestionBrief(questionId, scopeFor([churchAId]))
    const permanence = loaded.positions.find((p: { slug: string }) => p.slug === 'permanence')
    expect(permanence.holders).toEqual([])
    // And the argument attributed to that holder goes with them, rather than
    // becoming an unsourced claim.
    expect(permanence.evidence).toEqual([])
  })

  it('shows church B its own holder in its own tenant source', async () => {
    const loaded = await theologyQuestions.loadQuestionBrief(questionId, scopeFor([churchBId]))
    const permanence = loaded.positions.find((p: { slug: string }) => p.slug === 'permanence')
    expect(permanence.holders.map((h: { name: string }) => h.name)).toEqual(['B. Preacher'])
  })

  it('REGRESSION: serves scripture from the corpus and never a curator\'s wording', async () => {
    const loaded = await theologyQuestions.loadQuestionBrief(questionId, scopeFor([churchAId]))
    const exception = loaded.positions.find((p: { slug: string }) => p.slug === 'exception-clause')

    const scripture = exception.evidence.find((e: { kind: string }) => e.kind === 'SCRIPTURE')
    expect(scripture).toBeDefined()
    // The corpus wording is what a reader sees...
    expect(scripture.verses[0].text).toBe(MATTHEW_19_9)
    expect(scripture.verses[0].licenseNote).toContain('public domain')
    // ...and the row's own `argument` is blanked, so the curator's remembered
    // version cannot reach the page by any route.
    expect(scripture.argument).toBe('')
    expect(JSON.stringify(loaded)).not.toContain('Whoever divorces for any reason')
  })

  it('puts the anchor passage in the brief before anybody\'s reading of it', async () => {
    const brief = await theologyComparison.compare({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId]),
      questionId,
      churchId: churchAId,
    })
    expect(brief.scripture.map((v: { citation: string }) => v.citation)).toEqual(['Matthew 19:9'])
    expect(brief.scripture[0].text).toBe(MATTHEW_19_9)
  })

  it('reports the contested passage with both readings when both are reachable', async () => {
    // Church B reaches its own tenant holder as well as the shared one, so for
    // B the two positions genuinely meet on Matthew 19:9.
    const brief = await theologyComparison.compare({
      scripture: SCRIPTURE,
      scope: scopeFor([churchBId]),
      questionId,
      churchId: churchBId,
    })
    const contested = brief.analysis.contestedPassages.find(
      (c: { citation: string }) => c.citation === 'Matthew 19:9'
    )
    expect(contested).toBeDefined()
    expect(contested.readings.map((r: { positionLabel: string }) => r.positionLabel)).toEqual(
      expect.arrayContaining(['Exception clause', 'Permanence'])
    )
    expect(contested.verse.text).toBe(MATTHEW_19_9)
  })

  it('assembles a brief and records a run without the question text', async () => {
    const brief = await theologyComparison.compare({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId]),
      questionId,
      query: 'can I remarry after what my husband did',
      churchId: churchAId,
    })

    expect(brief.positions).toHaveLength(2)
    expect(brief.sharedConvictions).toEqual(['Marriage is instituted by God.'])
    expect(brief.provenance.caveats.length).toBeGreaterThan(0)

    const run = await prisma.comparisonBriefRun.findFirst({
      where: { questionId },
      orderBy: { createdAt: 'desc' },
      select: { queryHash: true, positionCount: true, scopeBands: true },
    })
    expect(run?.positionCount).toBe(2)
    expect(run?.scopeBands).toBe('TENANT,SHARED_RESEARCH,PUBLIC')
    expect(run?.queryHash).toMatch(/^[0-9a-f]{64}$/)
    expect(run?.queryHash).not.toContain('husband')
  })

  it('REGRESSION: a church\'s own question is invisible to another church', async () => {
    const privateQuestion = await prisma.theologicalQuestion.create({
      data: {
        slug: unique('church-b-only'),
        title: 'A subject church B is studying privately',
        churchId: churchBId,
        visibility: 'TENANT',
        status: 'PUBLISHED',
        sharedConvictions: [],
        openDisagreements: [],
        anchorCitations: [],
      },
      select: { id: true },
    })

    expect(
      await theologyQuestions.loadQuestionBrief(privateQuestion.id, scopeFor([churchAId]))
    ).toBeNull()
    expect(
      await theologyQuestions.loadQuestionBrief(privateQuestion.id, scopeFor([churchBId]))
    ).not.toBeNull()

    const listedForA = await theologyQuestions.listQuestions(scopeFor([churchAId]))
    expect(listedForA.map((q: { id: string }) => q.id)).not.toContain(privateQuestion.id)
  })

  it('does not match a free-text query on a single shared word', async () => {
    // A brief assembled against the wrong question is more misleading than no
    // brief: every position in it looks authoritative and none is about what
    // was asked.
    const vague = await theologyQuestions.findQuestionForQuery(scopeFor([churchAId]), 'marriage')
    expect(vague).toBeNull()

    const specific = await theologyQuestions.findQuestionForQuery(
      scopeFor([churchAId]),
      'what is the biblical position on divorce and remarriage'
    )
    expect(specific?.id).toBe(questionId)
  })

  it('leaves a DRAFT question unreachable', async () => {
    const draft = await prisma.theologicalQuestion.create({
      data: {
        slug: unique('half-assembled'),
        title: 'A half-assembled survey of instrumental music',
        visibility: 'SHARED_RESEARCH',
        status: 'DRAFT',
        sharedConvictions: [],
        openDisagreements: [],
        anchorCitations: [],
      },
      select: { id: true },
    })
    expect(
      await theologyQuestions.loadQuestionBrief(draft.id, scopeFor([churchAId]))
    ).toBeNull()
  })
})

describe('indexing an institutional source', () => {
  /**
   * A fake embedder. Every passage gets the same vector, which is all this
   * suite needs: it is testing the pipeline's bookkeeping -- chunk count,
   * ordinals, status transitions, screening -- not the ranking.
   */
  const fakeAi = {
    embed: async (texts: string[]) => texts.map(() => vectorAt(2)),
    transcribe: async () => ({ text: '', durationSeconds: null }),
  }

  async function draftSource(title: string): Promise<string> {
    const { sourceId } = await theologySources.registerSource({
      organisationId: orgBId,
      churchId: churchBId,
      traditionId,
      kind: 'DEBATE',
      title,
      author: 'B. Debater',
      visibility: 'SHARED_RESEARCH',
      rightsAttestedByUserId: 'test-admin',
    })
    return sourceId
  }

  it('registers as DRAFT, which is not retrievable, and only becomes READY once indexed', async () => {
    const sourceId = await draftSource(unique('A recorded debate'))

    // DRAFT first: a source with no embedded passages must not be rankable,
    // and status is what keeps it out of retrieval.
    const before = await prisma.theologicalSource.findUnique({
      where: { id: sourceId },
      select: { status: true },
    })
    expect(before?.status).toBe('DRAFT')

    const result = await theologyIndexing.indexSource(
      {
        sourceId,
        text:
          'The first speaker argued from Matthew 19:9 that the exception clause names one ground. ' +
          'The second replied that the exception permits separation only. '.repeat(40),
      },
      { ai: fakeAi, lookupVerses: async () => new Map() }
    )

    expect(result.passages).toBeGreaterThan(1)

    const after = await prisma.theologicalSource.findUnique({
      where: { id: sourceId },
      select: { status: true },
    })
    expect(after?.status).toBe('READY')

    const hits = await theologySearch.searchComparableSources({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId]),
      queryEmbedding: vectorAt(2),
      limit: 20,
    })
    expect(ids(hits)).toContain(sourceId)

    // The passages carry the source's visibility and owner, written by the
    // trigger, and consecutive ordinals from the chunker.
    const passages = await prisma.sourcePassage.findMany({
      where: { sourceId },
      orderBy: { ordinal: 'asc' },
      select: { ordinal: true, visibility: true, churchId: true, scriptureCheckRevision: true },
    })
    expect(passages.map((p: { ordinal: number }) => p.ordinal)).toEqual(
      passages.map((_: unknown, i: number) => i)
    )
    expect(passages[0].visibility).toBe('SHARED_RESEARCH')
    expect(passages[0].churchId).toBe(churchBId)
    // Screened before the source went READY, so a reader never meets an
    // unchecked passage.
    expect(passages[0].scriptureCheckRevision).not.toBeNull()
  })

  it('REGRESSION: a re-index replaces the previous passages rather than adding to them', async () => {
    const sourceId = await draftSource(unique('A re-indexed debate'))
    const text = 'A passage about the exception clause. '.repeat(60)

    const first = await theologyIndexing.indexSource({ sourceId, text }, { ai: fakeAi, lookupVerses: async () => new Map() })
    const second = await theologyIndexing.indexSource({ sourceId, text }, { ai: fakeAi, lookupVerses: async () => new Map() })

    expect(second.passages).toBe(first.passages)
    // Leaving the previous attempt's rows behind would return each passage
    // more than once.
    expect(await prisma.sourcePassage.count({ where: { sourceId } })).toBe(first.passages)
  })

  it('leaves the source FAILED, not READY, when embedding throws', async () => {
    const sourceId = await draftSource(unique('A failing debate'))
    const breaking = {
      embed: async () => {
        throw new Error('embeddings server unavailable')
      },
      transcribe: async () => ({ text: '', durationSeconds: null }),
    }

    await expect(
      theologyIndexing.indexSource(
        { sourceId, text: 'Some text about marriage. '.repeat(50) },
        { ai: breaking }
      )
    ).rejects.toThrow(/unavailable/)

    const row = await prisma.theologicalSource.findUnique({
      where: { id: sourceId },
      select: { status: true },
    })
    // FAILED is a state somebody can see and retry. READY with no passages
    // would be a source that silently returns nothing.
    expect(row?.status).toBe('FAILED')
    expect(
      ids(
        await theologySearch.searchComparableSources({
          scripture: SCRIPTURE,
          scope: scopeFor([churchAId]),
          queryEmbedding: vectorAt(2),
          limit: 20,
        })
      )
    ).not.toContain(sourceId)
  })

  it('refuses to index a sermon-backed source, by name', async () => {
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId: churchBId,
        ownerId: await ownerForChurch(churchBId),
        title: unique('A sermon source'),
        author: 'B. Preacher',
        sourceType: 'TEXT',
        status: 'READY',
      },
      select: { id: true },
    })
    const { sourceId } = await theologySources.publishSermon({
      churchId: churchBId,
      sermonId: sermon.id,
      visibility: 'TENANT',
    })

    await expect(
      theologyIndexing.indexSource({ sourceId, text: 'copy of the sermon' }, { ai: fakeAi })
    ).rejects.toThrow(/published sermon/i)
  })

  it('refuses empty text and text past the ceiling', async () => {
    const sourceId = await draftSource(unique('A bounded debate'))
    await expect(
      theologyIndexing.indexSource({ sourceId, text: '   ' }, { ai: fakeAi })
    ).rejects.toThrow(/no text/i)
    await expect(
      theologyIndexing.indexSource(
        { sourceId, text: 'x'.repeat(theologyIndexing.MAX_SOURCE_CHARS + 1) },
        { ai: fakeAi }
      )
    ).rejects.toThrow(/longer than/i)
  })

  it('refuses an institutional source with no owning church and no rights attestation', async () => {
    // The migration's CHECK constraints make a source with no owning church
    // reachable only at SHARED_RESEARCH or PUBLIC, and those bands require an
    // attestation. So whoever adds a journal article attests when they add it.
    await expect(
      theologySources.registerSource({
        organisationId: orgBId,
        churchId: null,
        kind: 'ARTICLE',
        title: 'A journal article',
        author: 'C. Author',
        visibility: 'TENANT',
      })
    ).rejects.toThrow(/must be shared for research or public/i)

    await expect(
      theologySources.registerSource({
        organisationId: orgBId,
        churchId: null,
        kind: 'ARTICLE',
        title: 'A journal article',
        author: 'C. Author',
        visibility: 'SHARED_RESEARCH',
      })
    ).rejects.toThrow(/rights confirmation/i)
  })

  it("refuses to file a church's source under another congregation's organisation", async () => {
    await expect(
      theologySources.registerSource({
        organisationId: orgBId,
        churchId: churchAId,
        kind: 'LECTURE',
        title: 'Misfiled lecture',
        author: 'A. Preacher',
        visibility: 'TENANT',
      })
    ).rejects.toThrow(/belongs to another church/i)
  })

  it('refuses a source with no named author', async () => {
    await expect(
      theologySources.registerSource({
        organisationId: orgBId,
        churchId: churchBId,
        kind: 'LECTURE',
        title: 'Anonymous lecture',
        author: '   ',
        visibility: 'TENANT',
      })
    ).rejects.toThrow(/author or speaker is required/i)
  })
})

describe('input guards', () => {
  it('refuses a query vector of the wrong width', async () => {
    await expect(
      theologySearch.searchComparableSources({
        scripture: SCRIPTURE,
        scope: scopeFor([churchAId]),
        queryEmbedding: new Array(8).fill(0),
      })
    ).rejects.toThrow(/dimension/)
  })

  it('refuses a query vector with a non-finite value', async () => {
    const bad = vectorAt(0)
    bad[1] = Number.NaN
    await expect(
      theologySearch.searchComparableSources({
        scripture: SCRIPTURE,
        scope: scopeFor([churchAId]),
        queryEmbedding: bad,
      })
    ).rejects.toThrow(/non-finite/)
  })

  it('treats an explicitly empty source restriction as no sources, not all sources', async () => {
    // Collapsing "restrict to nothing" into "no restriction" is how a filter
    // becomes a no-op.
    const hits = await theologySearch.searchComparableSources({
      scripture: SCRIPTURE,
      scope: scopeFor([churchAId]),
      queryEmbedding: A_VECTOR,
      sourceIds: [],
    })
    expect(hits).toEqual([])
  })
})
