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
