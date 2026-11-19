/**
 * @jest-environment node
 */

/**
 * A church curating its own research subjects, and only its own.
 *
 * Two boundaries are tested here, and the second is the one that would be easy
 * to miss in review.
 *
 * A church may edit ONLY questions carrying its own churchId. Platform-curated
 * questions are readable by every tenant and editable by none, because one
 * congregation quietly rewriting the shared corpus would make every brief
 * untrustworthy. Every refusal below is asserted to be a 404 with the same
 * message whether the row belongs to somebody else or does not exist: a church
 * has no business learning which.
 *
 * And `sourceId` arrives in a request body. A church must not be able to
 * attach an attribution to another congregation's TENANT source -- not because
 * the brief would show it (the read path drops it) but because the write
 * succeeding would confirm that the source id is real. The test constructs
 * exactly that source and asserts the write is refused.
 *
 * Runs against myvow_test, which must have the verse corpus seeded: the
 * citation rules are checked against real verses, not a stub, because the
 * whole point is that the corpus is the authority.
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
const curation = require('@/lib/theology/curation')
const settings = require('@/lib/theology/settings')
const theologyQuestions = require('@/lib/theology/questions')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

import { resolveComparisonScope } from '@/lib/theology/visibility'

/** The World English Bible text, exactly, for the corpus assertions. */
const MATTHEW_19_9 =
  'I tell you that whoever puts away his wife, except for sexual immorality, and marries another, commits adultery; and he who marries her when she is put away commits adultery.'

function unique(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

let churchAId: string
let churchBId: string
let orgAId: string
let orgBId: string
let aOwnSourceId: string
let bTenantSourceId: string
let bSharedSourceId: string
let traditionId: string
let platformQuestionId: string

async function makeChurch(name: string): Promise<string> {
  const church = await prisma.church.create({
    data: { name, slug: unique(name.toLowerCase().replace(/\W+/g, '-')) },
    select: { id: true },
  })
  return church.id
}

async function makeSource(input: {
  organisationId: string
  churchId: string | null
  visibility: 'TENANT' | 'SHARED_RESEARCH' | 'PUBLIC'
  title: string
}): Promise<string> {
  const attested = input.visibility !== 'TENANT'
  const source = await prisma.theologicalSource.create({
    data: {
      organisationId: input.organisationId,
      churchId: input.churchId,
      kind: 'LECTURE',
      status: 'READY',
      visibility: input.visibility,
      title: input.title,
      author: 'A. Speaker',
      rightsAttestedByUserId: attested ? 'test-admin' : null,
      rightsAttestedAt: attested ? new Date() : null,
    },
    select: { id: true },
  })
  return source.id
}

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  // The citation rules are checked against the real corpus. Seeded here so the
  // suite does not depend on another suite having run first.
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

  churchAId = await makeChurch('Curation Alpha')
  churchBId = await makeChurch('Curation Beta')

  const tradition = await prisma.theologicalTradition.create({
    data: { slug: unique('curation-tradition'), name: 'Churches of Christ', family: 'Restoration Movement' },
    select: { id: true },
  })
  traditionId = tradition.id

  orgAId = (
    await prisma.sourceOrganisation.create({
      data: { slug: unique('org-a'), name: 'Alpha congregation', kind: 'CONGREGATION', churchId: churchAId },
      select: { id: true },
    })
  ).id
  orgBId = (
    await prisma.sourceOrganisation.create({
      data: { slug: unique('org-b'), name: 'Beta congregation', kind: 'CONGREGATION', churchId: churchBId },
      select: { id: true },
    })
  ).id

  aOwnSourceId = await makeSource({
    organisationId: orgAId,
    churchId: churchAId,
    visibility: 'TENANT',
    title: unique('Alpha own lecture'),
  })
  bTenantSourceId = await makeSource({
    organisationId: orgBId,
    churchId: churchBId,
    visibility: 'TENANT',
    title: unique('Beta private lecture'),
  })
  bSharedSourceId = await makeSource({
    organisationId: orgBId,
    churchId: churchBId,
    visibility: 'SHARED_RESEARCH',
    title: unique('Beta shared lecture'),
  })

  // A platform-curated question: no churchId, readable by everyone.
  platformQuestionId = (
    await prisma.theologicalQuestion.create({
      data: {
        slug: unique('platform-curated'),
        title: 'A platform-curated subject',
        visibility: 'SHARED_RESEARCH',
        status: 'PUBLISHED',
        sharedConvictions: [],
        openDisagreements: [],
        anchorCitations: [],
      },
      select: { id: true },
    })
  ).id
}, 120000)

afterAll(async () => {
  await prisma.$disconnect()
})

describe('questions', () => {
  it('creates a church-owned question as a DRAFT by default', async () => {
    const { questionId } = await curation.createQuestion(
      churchAId,
      { title: 'What is the biblical position on divorce and remarriage?' },
      'user-a'
    )
    const row = await prisma.theologicalQuestion.findUnique({
      where: { id: questionId },
      select: { churchId: true, status: true, visibility: true, curatedByUserId: true, slug: true },
    })
    // DRAFT, because half a survey read as a whole one is worse than none.
    expect(row).toMatchObject({
      churchId: churchAId,
      status: 'DRAFT',
      visibility: 'TENANT',
      curatedByUserId: 'user-a',
    })
    // Suffixed, so two congregations can both study the same subject.
    expect(row?.slug).toMatch(/^what-is-the-biblical-position-on-divorce-and-remarriage-[a-z0-9]{1,6}$/)
  })

  it('lets two congregations curate the same subject', async () => {
    // The slug column is globally unique, so this would fail without the
    // random suffix. Asserted because it is the kind of constraint that only
    // bites on the second tenant.
    const title = 'What is the biblical position on instrumental music?'
    const a = await curation.createQuestion(churchAId, { title }, 'user-a')
    const b = await curation.createQuestion(churchBId, { title }, 'user-b')
    expect(a.questionId).not.toBe(b.questionId)
  })

  it('keeps only the anchor citations the corpus holds, and names the rest', async () => {
    const { questionId, rejectedCitations } = await curation.createQuestion(
      churchAId,
      {
        title: unique('A question with a bad anchor'),
        anchorCitations: ['Matthew 19:9', 'Hezekiah 3:16', 'Genesys 1:1'],
      },
      'user-a'
    )
    const row = await prisma.theologicalQuestion.findUnique({
      where: { id: questionId },
      select: { anchorCitations: true },
    })
    expect(row?.anchorCitations).toEqual(['Matthew 19:9'])
    // Named back rather than silently dropped: a bad reference is a mistake to
    // show the curator while they are still looking at the form.
    expect(rejectedCitations).toEqual(expect.arrayContaining(['Hezekiah 3:16', 'Genesys 1:1']))
  })

  it('REGRESSION: refuses to edit another church\'s question', async () => {
    const { questionId } = await curation.createQuestion(
      churchBId,
      { title: unique('Beta subject') },
      'user-b'
    )
    await expect(
      curation.updateQuestion(churchAId, questionId, { title: 'Hijacked' }, 'user-a')
    ).rejects.toMatchObject({ status: 404, message: 'That question does not belong to this church.' })
    await expect(curation.deleteQuestion(churchAId, questionId)).rejects.toMatchObject({
      status: 404,
    })

    // And it is untouched.
    const row = await prisma.theologicalQuestion.findUnique({
      where: { id: questionId },
      select: { title: true },
    })
    expect(row?.title).not.toBe('Hijacked')
  })

  it('REGRESSION: refuses to edit a platform-curated question', async () => {
    // churchId is null, so no congregation owns it. One church rewriting the
    // shared corpus is the failure that would make every brief untrustworthy.
    await expect(
      curation.updateQuestion(churchAId, platformQuestionId, { title: 'Ours now' }, 'user-a')
    ).rejects.toMatchObject({ status: 404 })
    await expect(curation.deleteQuestion(churchAId, platformQuestionId)).rejects.toMatchObject({
      status: 404,
    })
  })

  it('gives a missing question and another church\'s the same refusal', async () => {
    // Identical status and message, so the write path is not an oracle for
    // which question ids exist.
    const { questionId } = await curation.createQuestion(
      churchBId,
      { title: unique('Beta subject two') },
      'user-b'
    )
    const other = await curation
      .updateQuestion(churchAId, questionId, { title: 'x' }, 'user-a')
      .catch((e: { status: number; message: string }) => e)
    const missing = await curation
      .updateQuestion(churchAId, '00000000-0000-0000-0000-000000000000', { title: 'x' }, 'user-a')
      .catch((e: { status: number; message: string }) => e)
    expect(other.status).toBe(missing.status)
    expect(other.message).toBe(missing.message)
  })

  it('bounds the editorial statements', async () => {
    await expect(
      curation.createQuestion(
        churchAId,
        {
          title: unique('Too many convictions'),
          sharedConvictions: Array.from({ length: 50 }, (_, i) => `conviction ${i}`),
        },
        'user-a'
      )
    ).rejects.toMatchObject({ status: 400 })
  })

  it('lists this church\'s questions including drafts, and no other church\'s', async () => {
    const listed = await curation.listChurchQuestions(churchAId)
    const ids = listed.map((q: { id: string }) => q.id)
    expect(ids).not.toContain(platformQuestionId)
    expect(listed.some((q: { status: string }) => q.status === 'DRAFT')).toBe(true)

    const bQuestions = await curation.listChurchQuestions(churchBId)
    for (const q of bQuestions) expect(ids).not.toContain(q.id)
  })

  it('a draft is invisible to the church\'s own members until published', async () => {
    const { questionId } = await curation.createQuestion(
      churchAId,
      { title: unique('A draft subject'), status: 'DRAFT' },
      'user-a'
    )
    const scope = resolveComparisonScope({ signedIn: true, churchIds: [churchAId] })
    expect(await theologyQuestions.loadQuestionBrief(questionId, scope)).toBeNull()

    await curation.updateQuestion(
      churchAId,
      questionId,
      { title: unique('A published subject'), status: 'PUBLISHED' },
      'user-a'
    )
    expect(await theologyQuestions.loadQuestionBrief(questionId, scope)).not.toBeNull()
  })
})

describe('positions', () => {
  let questionId: string

  beforeAll(async () => {
    questionId = (
      await curation.createQuestion(churchAId, { title: unique('Position host') }, 'user-a')
    ).questionId
  })

  it('creates a position with a tradition, and allows none', async () => {
    const withTradition = await curation.createPosition(churchAId, questionId, {
      label: 'The exception clause permits remarriage',
      claim: 'Sexual immorality is a ground, and the innocent party may remarry.',
      traditionId,
    })
    const without = await curation.createPosition(churchAId, questionId, {
      label: 'Permanence',
      claim: 'Remarriage after divorce is adultery in every case.',
    })

    const rows = await prisma.theologicalPosition.findMany({
      where: { id: { in: [withTradition.positionId, without.positionId] } },
      select: { id: true, traditionId: true, sortOrder: true, slug: true },
      orderBy: { sortOrder: 'asc' },
    })
    expect(rows[0].traditionId).toBe(traditionId)
    expect(rows[1].traditionId).toBeNull()
    // Ordered by insertion, so a brief shows them in the order curated.
    expect(rows.map((r: { sortOrder: number }) => r.sortOrder)).toEqual([0, 1])
  })

  it('refuses a tradition that does not exist', async () => {
    await expect(
      curation.createPosition(churchAId, questionId, {
        label: 'x',
        claim: 'y',
        traditionId: '00000000-0000-0000-0000-000000000000',
      })
    ).rejects.toMatchObject({ status: 404 })
  })

  it('REGRESSION: refuses to add a position to another church\'s question', async () => {
    await expect(
      curation.createPosition(churchBId, questionId, { label: 'x', claim: 'y' })
    ).rejects.toMatchObject({ status: 404 })
  })

  it('requires a label and a claim', async () => {
    await expect(
      curation.createPosition(churchAId, questionId, { label: '  ', claim: 'y' })
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      curation.createPosition(churchAId, questionId, { label: 'x', claim: '   ' })
    ).rejects.toMatchObject({ status: 400 })
  })
})

describe('holders', () => {
  let questionId: string
  let positionId: string

  beforeAll(async () => {
    questionId = (
      await curation.createQuestion(churchAId, { title: unique('Holder host') }, 'user-a')
    ).questionId
    positionId = (
      await curation.createPosition(churchAId, questionId, { label: 'A view', claim: 'A claim.' })
    ).positionId
  })

  it('records an attribution against this church\'s own source', async () => {
    const { holderId } = await curation.createHolder(churchAId, positionId, {
      sourceId: aOwnSourceId,
      holderName: 'A. Preacher',
      holderRole: 'Evangelist',
      stanceNote: 'Holds it as a permissible reading.',
    })
    const row = await prisma.positionHolder.findUnique({
      where: { id: holderId },
      select: { sourceId: true, organisationId: true, holderName: true },
    })
    // The organisation is carried from the source, so a brief can say which
    // institution the attribution came from without another lookup.
    expect(row).toMatchObject({
      sourceId: aOwnSourceId,
      organisationId: orgAId,
      holderName: 'A. Preacher',
    })
  })

  it('records an attribution against another organisation\'s shared source', async () => {
    // This is the point of the engine: comparing across organisations.
    const { holderId } = await curation.createHolder(churchAId, positionId, {
      sourceId: bSharedSourceId,
      holderName: 'B. Lecturer',
    })
    expect(holderId).toBeTruthy()
  })

  it('REGRESSION: refuses an attribution against another church\'s tenant-only source', async () => {
    // The read path would drop it anyway. The write is refused so that a
    // request body cannot confirm the source id is real.
    await expect(
      curation.createHolder(churchAId, positionId, {
        sourceId: bTenantSourceId,
        holderName: 'B. Preacher',
      })
    ).rejects.toMatchObject({ status: 404, message: 'That source is not one you can cite.' })

    expect(
      await prisma.positionHolder.count({ where: { positionId, sourceId: bTenantSourceId } })
    ).toBe(0)
  })

  it('gives an unreachable source and a missing one the same refusal', async () => {
    const unreachable = await curation
      .createHolder(churchAId, positionId, { sourceId: bTenantSourceId, holderName: 'X' })
      .catch((e: { status: number; message: string }) => e)
    const missing = await curation
      .createHolder(churchAId, positionId, {
        sourceId: '00000000-0000-0000-0000-000000000000',
        holderName: 'X',
      })
      .catch((e: { status: number; message: string }) => e)
    expect(unreachable.message).toBe(missing.message)
    expect(unreachable.status).toBe(missing.status)
  })

  it('refuses a withdrawn source', async () => {
    const doomed = await makeSource({
      organisationId: orgAId,
      churchId: churchAId,
      visibility: 'TENANT',
      title: unique('Withdrawn lecture'),
    })
    await prisma.theologicalSource.update({
      where: { id: doomed },
      data: { status: 'WITHDRAWN', withdrawnAt: new Date(), withdrawnReason: 'Rights.' },
    })
    await expect(
      curation.createHolder(churchAId, positionId, { sourceId: doomed, holderName: 'X' })
    ).rejects.toMatchObject({ status: 404 })
  })

  it('refuses the same attribution twice', async () => {
    const payload = { sourceId: aOwnSourceId, holderName: 'C. Twice' }
    await curation.createHolder(churchAId, positionId, payload)
    // Counted twice in a brief is counted wrongly.
    await expect(curation.createHolder(churchAId, positionId, payload)).rejects.toMatchObject({
      status: 409,
    })
  })

  it('curates from the wider corpus even when the church reads OWN_ONLY', async () => {
    // The setting governs what MEMBERS read in a brief, not what elders may
    // cite while building one.
    await settings.setComparisonScope(churchAId, 'OWN_ONLY')
    try {
      const { holderId } = await curation.createHolder(churchAId, positionId, {
        sourceId: bSharedSourceId,
        holderName: 'D. Elsewhere',
      })
      expect(holderId).toBeTruthy()
    } finally {
      await settings.setComparisonScope(churchAId, 'SHARED')
    }
  })

  it('REGRESSION: removing an attribution removes the arguments attributed to it', async () => {
    const { holderId } = await curation.createHolder(churchAId, positionId, {
      sourceId: aOwnSourceId,
      holderName: 'E. Removable',
    })
    const { evidenceId } = await curation.createEvidence(churchAId, positionId, {
      kind: 'INTERPRETATION',
      citations: ['Matthew 19:9'],
      argument: 'Their reading of the exception.',
      holderId,
    })

    await curation.deleteHolder(churchAId, holderId)

    // An argument whose author has been removed would otherwise be an
    // unsourced claim sitting in a brief.
    expect(await prisma.positionEvidence.count({ where: { id: evidenceId } })).toBe(0)
  })
})

describe('evidence', () => {
  let questionId: string
  let positionId: string
  let otherPositionId: string

  beforeAll(async () => {
    questionId = (
      await curation.createQuestion(churchAId, { title: unique('Evidence host') }, 'user-a')
    ).questionId
    positionId = (
      await curation.createPosition(churchAId, questionId, { label: 'A view', claim: 'A claim.' })
    ).positionId
    otherPositionId = (
      await curation.createPosition(churchAId, questionId, {
        label: 'Another view',
        claim: 'Another claim.',
      })
    ).positionId
  })

  it('REGRESSION: stores no typed text on a scripture entry', async () => {
    const mangled = 'Whoever divorces his wife for any reason and remarries commits adultery.'
    const { evidenceId } = await curation.createEvidence(churchAId, positionId, {
      kind: 'SCRIPTURE',
      citations: ['Matthew 19:9'],
      // A curator's remembered wording, submitted anyway.
      argument: mangled,
    })
    const row = await prisma.positionEvidence.findUnique({
      where: { id: evidenceId },
      select: { argument: true, citations: true, citationsVerifiedAt: true },
    })
    // Not stored at all, so there is nowhere for it to leak from later.
    expect(row?.argument).toBe('')
    expect(row?.citations).toEqual(['Matthew 19:9'])
    expect(row?.citationsVerifiedAt).not.toBeNull()
  })

  it('refuses a scripture entry whose references the corpus cannot vouch for', async () => {
    // Stored, it would be silently dropped at read time, which looks to a
    // curator like the save failing at random.
    await expect(
      curation.createEvidence(churchAId, positionId, {
        kind: 'SCRIPTURE',
        citations: ['Hezekiah 3:16'],
      })
    ).rejects.toMatchObject({ status: 400 })

    await expect(
      curation.createEvidence(churchAId, positionId, { kind: 'SCRIPTURE', citations: [] })
    ).rejects.toMatchObject({ status: 400 })
  })

  it('keeps an argument whose reference is mistyped, and names the reference', async () => {
    const { evidenceId, rejectedCitations } = await curation.createEvidence(
      churchAId,
      positionId,
      {
        kind: 'INTERPRETATION',
        citations: ['Matthew 19:9', 'Genesys 1:1'],
        argument: 'The exception names one ground and no others.',
      }
    )
    const row = await prisma.positionEvidence.findUnique({
      where: { id: evidenceId },
      select: { citations: true, argument: true, citationsVerifiedAt: true },
    })
    expect(row?.citations).toEqual(['Matthew 19:9'])
    expect(row?.argument).toBe('The exception names one ground and no others.')
    // Null, because not everything the curator typed verified. A brief reads
    // this to know not to claim the row's references were all checked.
    expect(row?.citationsVerifiedAt).toBeNull()
    expect(rejectedCitations).toEqual(['Genesys 1:1'])
  })

  it('requires an argument for every kind but scripture', async () => {
    await expect(
      curation.createEvidence(churchAId, positionId, {
        kind: 'INFERENCE',
        citations: ['Matthew 19:9'],
        argument: '   ',
      })
    ).rejects.toMatchObject({ status: 400 })
  })

  it('refuses an unknown kind', async () => {
    await expect(
      curation.createEvidence(churchAId, positionId, { kind: 'VIBES', argument: 'x' })
    ).rejects.toMatchObject({ status: 400 })
  })

  it('REGRESSION: refuses an argument attributed to a holder of a different position', async () => {
    const { holderId } = await curation.createHolder(churchAId, otherPositionId, {
      sourceId: aOwnSourceId,
      holderName: 'F. Elsewhere',
    })
    // Attributing it here would put words in the mouth of somebody who never
    // held this position.
    await expect(
      curation.createEvidence(churchAId, positionId, {
        kind: 'INTERPRETATION',
        argument: 'x',
        holderId,
      })
    ).rejects.toMatchObject({ status: 404 })
  })

  it('REGRESSION: refuses to add evidence to another church\'s position', async () => {
    await expect(
      curation.createEvidence(churchBId, positionId, { kind: 'TRADITION', argument: 'x' })
    ).rejects.toMatchObject({ status: 404 })
  })
})

describe('reading for the curation screen', () => {
  it('offers only sources an attribution would survive', async () => {
    const offered = await curation.citableSources(churchAId)
    const ids = offered.map((s: { id: string }) => s.id)
    expect(ids).toContain(aOwnSourceId)
    expect(ids).toContain(bSharedSourceId)
    // Offering something the resulting attribution would be refused for is
    // worse than offering less.
    expect(ids).not.toContain(bTenantSourceId)

    const own = offered.find((s: { id: string }) => s.id === aOwnSourceId)
    expect(own?.isOwnChurch).toBe(true)
    const other = offered.find((s: { id: string }) => s.id === bSharedSourceId)
    expect(other?.isOwnChurch).toBe(false)
  })

  it('returns the whole tree for one of this church\'s questions, and null for another\'s', async () => {
    const { questionId } = await curation.createQuestion(
      churchAId,
      { title: unique('Tree host'), anchorCitations: ['Matthew 19:9'] },
      'user-a'
    )
    const { positionId } = await curation.createPosition(churchAId, questionId, {
      label: 'A view',
      claim: 'A claim.',
    })
    await curation.createHolder(churchAId, positionId, {
      sourceId: aOwnSourceId,
      holderName: 'G. Named',
    })
    await curation.createEvidence(churchAId, positionId, {
      kind: 'SCRIPTURE',
      citations: ['Matthew 19:9'],
    })

    const tree = await curation.readChurchQuestion(churchAId, questionId)
    expect(tree.anchorCitations).toEqual(['Matthew 19:9'])
    expect(tree.positions).toHaveLength(1)
    expect(tree.positions[0].holders[0].holderName).toBe('G. Named')
    expect(tree.positions[0].evidence[0].kind).toBe('SCRIPTURE')

    expect(await curation.readChurchQuestion(churchBId, questionId)).toBeNull()
  })

  it('deleting a question takes its positions, attributions and arguments', async () => {
    const { questionId } = await curation.createQuestion(
      churchAId,
      { title: unique('Doomed subject') },
      'user-a'
    )
    const { positionId } = await curation.createPosition(churchAId, questionId, {
      label: 'A view',
      claim: 'A claim.',
    })
    await curation.createHolder(churchAId, positionId, {
      sourceId: aOwnSourceId,
      holderName: 'H. Doomed',
    })
    await curation.createEvidence(churchAId, positionId, { kind: 'TRADITION', argument: 'Historic.' })

    await curation.deleteQuestion(churchAId, questionId)

    expect(await prisma.theologicalPosition.count({ where: { id: positionId } })).toBe(0)
    expect(await prisma.positionHolder.count({ where: { positionId } })).toBe(0)
    expect(await prisma.positionEvidence.count({ where: { positionId } })).toBe(0)
  })
})

describe('the comparison scope setting', () => {
  it('defaults to SHARED', async () => {
    const fresh = await makeChurch('Scope Default')
    const read = await settings.readTheologySettings(fresh)
    expect(read.comparisonScope).toBe('SHARED')
  })

  it('sets and reads OWN_ONLY', async () => {
    await settings.setComparisonScope(churchAId, 'OWN_ONLY')
    expect((await settings.readTheologySettings(churchAId)).comparisonScope).toBe('OWN_ONLY')
    await settings.setComparisonScope(churchAId, 'SHARED')
    expect((await settings.readTheologySettings(churchAId)).comparisonScope).toBe('SHARED')
  })

  it('refuses any other value', async () => {
    await expect(settings.setComparisonScope(churchAId, 'EVERYTHING')).rejects.toMatchObject({
      status: 400,
    })
    // And the CHECK constraint refuses it too, if a code path ever got past
    // the validation above.
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE churches SET "theologyComparisonScope" = 'EVERYTHING' WHERE id = '${churchAId}'::uuid`
      )
    ).rejects.toThrow()
  })

  it('REGRESSION: narrowing the read scope retracts no published source', async () => {
    const before = await settings.readTheologySettings(churchBId)
    await settings.setComparisonScope(churchBId, 'OWN_ONLY')
    try {
      const after = await settings.readTheologySettings(churchBId)
      // The whole point of the setting being separate from SourceVisibility.
      expect(after.contributed).toEqual(before.contributed)
      const stillShared = await prisma.theologicalSource.findUnique({
        where: { id: bSharedSourceId },
        select: { visibility: true },
      })
      expect(stillShared?.visibility).toBe('SHARED_RESEARCH')
    } finally {
      await settings.setComparisonScope(churchBId, 'SHARED')
    }
  })

  it('counts what this church has contributed and curated', async () => {
    const read = await settings.readTheologySettings(churchBId)
    expect(read.contributed.sharedResearch).toBeGreaterThanOrEqual(1)
    expect(read.contributed.tenant).toBeGreaterThanOrEqual(1)
    expect(read.questions.draft + read.questions.published).toBeGreaterThanOrEqual(1)
  })

  it('refuses a church that does not exist', async () => {
    await expect(
      settings.setComparisonScope('00000000-0000-0000-0000-000000000000', 'SHARED')
    ).rejects.toMatchObject({ status: 404 })
  })
})
