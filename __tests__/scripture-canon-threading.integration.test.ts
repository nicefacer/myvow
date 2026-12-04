/**
 * @jest-environment node
 */

// Makes this file a module; see __tests__/test-files-are-modules.test.ts.
export {}

/**
 * A Catholic library's citation to Sirach survives the whole path.
 *
 * This is what Phase B was for. Before it, resolveBook knew 66 books, so a
 * parish citing Sirach 3 had the sentence cut by a guardrail that was working
 * exactly as designed and was simply wrong about the world -- and the member
 * saw an answer with a hole in it while every log said the check had passed.
 *
 * The path has four places that must agree about which Bible a turn is being
 * checked against: the allowlist (what retrieval is allowed to make citable),
 * the corpus filter (which editions exist), the verse lookup (what the words
 * are), and the verifier (what counts as a book). Threading one and missing
 * another is worse than threading none: the citation resolves and the
 * quotation is then judged against an edition that does not contain it, so a
 * faithful quotation is reported as a misquote of an absent verse.
 *
 * Runs against myvow_test.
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
const { ensureWebEdition } = require('./helpers/web-edition')
const owner = require('@/lib/knowledge/owner')
const tradition = require('@/lib/knowledge/tradition')
const corpus = require('@/lib/scripture/corpus')
const { buildAllowlist } = require('@/lib/scripture/allowlist')
const { verifyResponse } = require('@/lib/scripture/verify')
const { verifyAndSanitiseTurn } = require('@/lib/scripture/turn')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/** Sirach 3:12, as a Catholic edition would carry it. */
const SIRACH_312 = 'My son, help your father in his old age, and do not grieve him in his life.'
const DRA = 'DRA_TEST'

async function catholicEdition(): Promise<void> {
  await prisma.scriptureTranslation.upsert({
    where: { code: DRA },
    create: {
      code: DRA,
      name: 'Test Catholic edition',
      canon: 'CATHOLIC',
      isPublicDomain: true,
      licenseNote: 'Test edition.',
      corpusSha256: 'c'.repeat(64),
      reviewStatus: 'APPROVED',
      isAvailable: true,
    },
    update: { isAvailable: true, reviewStatus: 'APPROVED' },
  })
  await prisma.scriptureVerse.upsert({
    where: {
      translation_book_chapter_verse: {
        translation: DRA,
        book: 'Sirach',
        chapter: 3,
        verse: 12,
      },
    },
    create: {
      translation: DRA,
      book: 'Sirach',
      chapter: 3,
      verse: 12,
      text: SIRACH_312,
      licenseNote: 'Test edition.',
    },
    update: { text: SIRACH_312 },
  })
}

async function catholicLibrary(): Promise<string> {
  const church = await prisma.church.create({
    data: { name: `Parish ${suffix()}`, slug: `p-${suffix()}` },
    select: { id: true },
  })
  const ownerId = await owner.ownerForChurch(church.id)
  await tradition.upsertTraditionProfile(ownerId, {
    tradition: 'Roman Catholic',
    canon: 'CATHOLIC',
    translationCode: DRA,
    guidance: 'Speak with the warmth of a parish priest.',
    active: true,
  })
  return ownerId
}

beforeAll(async () => {
  await ensureWebEdition(prisma)
  await catholicEdition()
}, 60000)

afterAll(async () => {
  await prisma.$disconnect()
})

describe('the context a library reads', () => {
  it('returns the platform canon for an owner with no profile', async () => {
    const church = await prisma.church.create({
      data: { name: `Plain ${suffix()}`, slug: `pl-${suffix()}` },
      select: { id: true },
    })
    const ownerId = await owner.ownerForChurch(church.id)

    expect(await tradition.scriptureContextFor(ownerId)).toEqual({
      canon: 'PROTESTANT',
      translation: 'WEB',
    })
  })

  it("returns the library's own canon and edition", async () => {
    const ownerId = await catholicLibrary()
    expect(await tradition.scriptureContextFor(ownerId)).toEqual({
      canon: 'CATHOLIC',
      translation: DRA,
    })
  })

  // `active` governs whether the emphasis TEXT reaches the prompt. Gating the
  // canon on it would answer a parish out of a Protestant Bible for as long as
  // its emphasis draft sat unpublished.
  it('REGRESSION: an inactive profile still sets the canon, though its emphasis stays silent', async () => {
    const ownerId = await catholicLibrary()
    await prisma.ownerTraditionProfile.update({ where: { ownerId }, data: { active: false } })

    expect((await tradition.scriptureContextFor(ownerId)).canon).toBe('CATHOLIC')
    expect(await tradition.traditionGuidanceFor(ownerId)).toBe('')
  })
})

describe('a deuterocanonical citation end to end', () => {
  it('REGRESSION: Sirach reaches the allowlist for a Catholic library and not a Protestant one', async () => {
    const sources = [{ body: 'The homily drew on Sirach 3:12 at length.' }]

    expect(buildAllowlist(sources, 'CATHOLIC')).toEqual(['Sirach 3:12'])
    expect(buildAllowlist(sources, 'PROTESTANT')).toEqual([])
  })

  it('survives the corpus filter against a Catholic edition', async () => {
    expect(await corpus.filterToCorpus(['Sirach 3:12'], DRA)).toEqual(['Sirach 3:12'])
    // Not in the Protestant corpus, so it is filtered out there -- the
    // allowlist can only hold verses the edition actually contains.
    expect(await corpus.filterToCorpus(['Sirach 3:12'], 'WEB')).toEqual([])
  })

  it('passes the verifier when quoted faithfully', async () => {
    const response = {
      scripture_explanation: `Sirach 3:12 says, "${SIRACH_312}"`,
    }
    const verdict = verifyResponse({
      response,
      allowlist: ['Sirach 3:12'],
      verses: new Map([['Sirach 3:12', SIRACH_312]]),
      canon: 'CATHOLIC',
    })
    expect(verdict.violations).toEqual([])
    expect(verdict.ok).toBe(true)
  })

  // The whole path, with the lookup bound to the library's edition the way the
  // chat route binds it.
  it('REGRESSION: a faithful Sirach quotation survives a full turn', async () => {
    const ownerId = await catholicLibrary()
    const ctx = await tradition.scriptureContextFor(ownerId)
    const allowlist = await corpus.filterToCorpus(
      buildAllowlist([{ body: `A reading from Sirach 3:12.` }], ctx.canon),
      ctx.translation
    )
    expect(allowlist).toEqual(['Sirach 3:12'])

    const outcome = await verifyAndSanitiseTurn({
      object: { scripture_explanation: `Sirach 3:12 says, "${SIRACH_312}"` },
      allowlist,
      lookupVerses: (citations: unknown[]) => corpus.lookupVerses(citations, ctx.translation),
      canon: ctx.canon,
    })

    expect(outcome.violations).toEqual([])
    expect(outcome.persisted).not.toBeNull()
    expect((outcome.persisted as { scripture_explanation: string }).scripture_explanation).toContain(
      SIRACH_312
    )
  })
})

describe('outside_canon is reported as itself', () => {
  // Both outcomes cut the sentence. Only one of them is true, and an
  // administrator can act on the true one.
  it('REGRESSION: Sirach in a Protestant library is outside_canon, not unresolved', async () => {
    const verdict = verifyResponse({
      response: { scripture_explanation: 'As Sirach 3:12 teaches us.' },
      allowlist: [],
      verses: new Map(),
      canon: 'PROTESTANT',
    })
    expect(verdict.violations).toHaveLength(1)
    expect(verdict.violations[0].kind).toBe('outside_canon')
    expect(verdict.violations[0].citation).toContain('Sirach 3:12')
  })

  it('still reports a book no canon knows as unresolved', async () => {
    const verdict = verifyResponse({
      response: { scripture_explanation: 'As Hezekiah 3:12 teaches us.' },
      allowlist: [],
      verses: new Map(),
      canon: 'PROTESTANT',
    })
    expect(verdict.violations).toHaveLength(1)
    expect(verdict.violations[0].kind).toBe('unresolved_citation')
  })

  it('does not report a book the library does receive', async () => {
    const verdict = verifyResponse({
      response: { scripture_explanation: 'As Sirach 3:12 teaches us.' },
      allowlist: ['Sirach 3:12'],
      verses: new Map(),
      canon: 'CATHOLIC',
    })
    expect(verdict.violations).toEqual([])
  })
})

describe('the profile cannot name an edition of another canon', () => {
  // Resolving a citation in one canon and checking its wording against another
  // tradition's corpus would accept Sirach and then find no text for it, so
  // every faithful quotation would be reported as a misquote.
  it('REGRESSION: a Catholic profile refuses a Protestant-only edition', async () => {
    const church = await prisma.church.create({
      data: { name: `Mismatch ${suffix()}`, slug: `mm-${suffix()}` },
      select: { id: true },
    })
    const ownerId = await owner.ownerForChurch(church.id)

    await expect(
      tradition.upsertTraditionProfile(ownerId, {
        canon: 'CATHOLIC',
        translationCode: 'WEB',
        guidance: 'x',
        active: true,
      })
    ).rejects.toThrow(/contains the PROTESTANT canon/)
  })

  it('refuses an edition nobody registered', async () => {
    const church = await prisma.church.create({
      data: { name: `Unknown ${suffix()}`, slug: `un-${suffix()}` },
      select: { id: true },
    })
    const ownerId = await owner.ownerForChurch(church.id)

    await expect(
      tradition.upsertTraditionProfile(ownerId, {
        canon: 'PROTESTANT',
        translationCode: 'NOPE',
        guidance: 'x',
        active: true,
      })
    ).rejects.toThrow()
  })
})

/**
 * The ingest side of the same agreement, which was missing.
 *
 * The tests above cover the answering path: the allowlist, the corpus filter,
 * the verse lookup and the verifier all agree about which Bible a turn is
 * checked against. The storing and retrieving path did not. The scanner has
 * accepted a canon since Phase B, but nothing on that path passed one, so
 * every passage was judged against the 66-book list whatever its library
 * reads.
 *
 * What that cost a parish, concretely: a sermon quoting Sirach 3:12 faithfully
 * had the citation recorded as unresolvable at ingest, and the sentence
 * carrying it cut out of the passage on the way out of search. The answering
 * path would have accepted the same words. So the two halves disagreed, the
 * member saw teaching with a hole in it, and the church's own report said the
 * passage needed review -- for quoting its own Bible correctly.
 *
 * Both halves are asserted here, because they fail independently: the check
 * writes the findings and the screen applies them, and threading the canon
 * into one and not the other leaves the bug in place with half the evidence
 * pointing the other way.
 */
describe('a deuterocanonical citation through ingest and retrieval', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const check = require('@/lib/sermons/scripture-check')
  const search = require('@/lib/sermons/search')
  const { makeIndexable } = require('./helpers/indexable-document')
  const { EMBEDDING_DIMENSIONS } = require('@/lib/sermons/embedding-config')
  /* eslint-enable @typescript-eslint/no-var-requires */

  const PASSAGE = `Sirach 3:12 says "${SIRACH_312}" Honour your parents while you can.`
  const QUERY = new Array(EMBEDDING_DIMENSIONS).fill(0)
  QUERY[0] = 1

  async function parishSermon(ownerId: string): Promise<{ sermonId: string; churchId: string }> {
    const row = await prisma.knowledgeOwner.findUnique({
      where: { id: ownerId },
      select: { churchId: true },
    })
    const churchId = row.churchId as string
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId,
        ownerId,
        title: `Honour your father ${suffix()}`,
        author: 'Fr Test',
        sourceType: 'TEXT',
        status: 'READY',
      },
      select: { id: true },
    })
    await makeIndexable(prisma, sermon.id)
    const chunk = await prisma.documentChunk.create({
      data: { documentId: sermon.id, churchId, ownerId, ordinal: 0, content: PASSAGE },
      select: { id: true },
    })
    await prisma.$executeRawUnsafe(
      `UPDATE document_chunks SET embedding = '[${QUERY.join(',')}]'::vector WHERE id = $1::uuid`,
      chunk.id
    )
    return { sermonId: sermon.id, churchId }
  }

  it('REGRESSION: the check records no finding against a parish quoting Sirach faithfully', async () => {
    const ownerId = await catholicLibrary()
    const { sermonId } = await parishSermon(ownerId)

    const result = await check.checkSermonScripture(sermonId)
    expect(result.passages).toBe(1)
    // Before the canon reached this path: one UNRESOLVED_CITATION, because
    // Sirach is not one of the 66 books the default list knows.
    expect(result.findings).toBe(0)

    const stored = await prisma.documentChunk.findFirst({
      where: { documentId: sermonId },
      select: { scriptureFindings: true, scriptureFindingCount: true },
    })
    expect(stored.scriptureFindingCount).toBe(0)
    expect(stored.scriptureFindings).toEqual([])
  })

  it('REGRESSION: the parish gets its own sentence back out of search, Sirach and all', async () => {
    const ownerId = await catholicLibrary()
    const { sermonId } = await parishSermon(ownerId)
    await check.checkSermonScripture(sermonId)

    const hits = await search.searchSermons({
      ownerId,
      queryEmbedding: QUERY,
      queryText: 'honour your father Sirach',
      limit: 5,
    })
    const hit = hits.find((h: { sermonId: string }) => h.sermonId === sermonId)
    expect(hit).toBeDefined()
    // The whole sentence, not the passage with its citation cut away.
    expect(hit.content).toContain('Sirach 3:12')
    expect(hit.content).toContain(SIRACH_312)
  })

  // The citation index is written under the library's canon too, so the same
  // passage uploaded to two libraries indexes differently. That is not a
  // quirk: for a Protestant library Sirach is not a book, so "what has been
  // taught on Sirach 3:12" has no answer there and must not be given one.
  it('REGRESSION: indexes Sirach as a citation for a parish and not for a chapel', async () => {
    const parishOwner = await catholicLibrary()
    const parish = await parishSermon(parishOwner)
    await check.checkSermonScripture(parish.sermonId)

    const chapel = await prisma.church.create({
      data: { name: `Chapel ${suffix()}`, slug: `cc-${suffix()}` },
      select: { id: true },
    })
    const chapelOwner = await owner.ownerForChurch(chapel.id)
    const chapelSermon = await parishSermon(chapelOwner)
    await check.checkSermonScripture(chapelSermon.sermonId)

    const parishRow = await prisma.documentChunk.findFirst({
      where: { documentId: parish.sermonId },
      select: { citations: true },
    })
    const chapelRow = await prisma.documentChunk.findFirst({
      where: { documentId: chapelSermon.sermonId },
      select: { citations: true },
    })
    expect(parishRow.citations).toEqual(['Sirach 3:12'])
    expect(chapelRow.citations).toEqual([])

    // And the arm follows the index: the parish can look the reference up.
    const found = await search.citationArm({
      ownerId: parishOwner,
      citations: ['Sirach 3:12'],
      queryEmbedding: QUERY,
      candidates: 10,
    })
    expect(found.map((r: { sermonId: string }) => r.sermonId)).toContain(parish.sermonId)
  })

  // The query side of the same canon, which is a separate place to get it
  // wrong. searchSermons parses the member's words into citations before the
  // arm runs; parsed under the platform canon, "Sirach 3:12" is not a
  // reference at all, so the arm receives an empty list and the parish's
  // lookup silently falls back to the other two arms -- which is the failure
  // that looks like poor relevance rather than a bug.
  it('REGRESSION: parses a parish question naming Sirach as a citation', async () => {
    const parishOwner = await catholicLibrary()
    const parish = await parishSermon(parishOwner)
    await check.checkSermonScripture(parish.sermonId)

    const hits = await search.searchSermons({
      ownerId: parishOwner,
      queryEmbedding: QUERY,
      queryText: 'What has been taught on Sirach 3:12?',
      limit: 5,
    })
    const hit = hits.find((h: { sermonId: string }) => h.sermonId === parish.sermonId)
    expect(hit).toBeDefined()
    expect(hit.foundBy).toContain('citation')
  })

  // The guardrail has to keep working for the library that reads a canon
  // without Sirach in it. Threading the canon must not have turned the check
  // into a check of nothing.
  it('REGRESSION: a Protestant library still has an unresolvable Sirach citation cut', async () => {
    const church = await prisma.church.create({
      data: { name: `Chapel ${suffix()}`, slug: `c-${suffix()}` },
      select: { id: true },
    })
    const ownerId = await owner.ownerForChurch(church.id)
    // No tradition profile: the platform's own canon, which has 66 books.
    const { sermonId } = await parishSermon(ownerId)

    const result = await check.checkSermonScripture(sermonId)
    expect(result.findings).toBeGreaterThan(0)

    const hits = await search.searchSermons({
      ownerId,
      queryEmbedding: QUERY,
      queryText: 'honour your father Sirach',
      limit: 5,
    })
    const hit = hits.find((h: { sermonId: string }) => h.sermonId === sermonId)
    // The teaching survives; the sentence carrying the citation this library
    // cannot vouch for does not.
    expect(hit).toBeDefined()
    expect(hit.content).not.toContain(SIRACH_312)
    expect(hit.content).toContain('Honour your parents while you can.')
  })
})
