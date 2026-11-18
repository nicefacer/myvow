/**
 * @jest-environment node
 */

// Makes this file a module; see __tests__/test-files-are-modules.test.ts.
export {}

/**
 * The translation registry, and the gate that keeps an unchecked text quiet.
 *
 * Two properties are tested here, and both are enforced by the database rather
 * than by a write path, because a second route, a migration or a psql session
 * could otherwise make an unreviewed corpus quotable with one boolean.
 *
 *   1. isAvailable may be true only for an APPROVED edition whose corpus
 *      checksum was recorded.
 *   2. An edition that is not available returns NOTHING from corpus lookups.
 *      It never falls back to the platform's own text.
 *
 * The second is what lets the registry ship before every canon's corpus has
 * arrived: an unsourced canon becomes a visible gap. Falling back would answer
 * a Catholic parish out of a Protestant canon -- a doctrinal error delivered
 * as a verified fact, and invisible, because every citation would check out.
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
const corpus = require('@/lib/scripture/corpus')
const { ensureWebEdition, WEB_CORPUS_SHA256 } = require('./helpers/web-edition')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const SHA = 'a'.repeat(64)

async function registerEdition(
  code: string,
  opts: { canon?: string; approved?: boolean; available?: boolean; sha?: string | null } = {}
) {
  await prisma.scriptureTranslation.create({
    data: {
      code,
      name: `${code} edition`,
      canon: opts.canon ?? 'CATHOLIC',
      isPublicDomain: true,
      licenseNote: 'Test edition.',
      corpusSha256: opts.sha === undefined ? SHA : opts.sha,
      reviewStatus: opts.approved === false ? 'PENDING_REVIEW' : 'APPROVED',
      isAvailable: opts.available ?? false,
    },
  })
}

afterAll(async () => {
  await prisma.$disconnect()
})

beforeAll(async () => {
  // Order-independence, not a shortcut: another suite truncates every table in
  // public, and this one must not depend on jest's file order. In production
  // the migration inserts this row; here the helper restores exactly it.
  await ensureWebEdition(prisma)
})

describe('the WEB edition the guardrail has always used', () => {
  // Asserts the state the platform requires, which the migration establishes
  // and the helper above restores. It is deliberately not a claim that the
  // migration ran: a suite sharing a truncated database cannot prove that, and
  // pretending otherwise would be the kind of test that passes for the wrong
  // reason. What it does prove is that nothing here has quietly changed the
  // canon, the approval or the checksum the guardrail depends on.
  it('is registered, approved, available, and carries its file checksum', async () => {
    const web = await prisma.scriptureTranslation.findUnique({ where: { code: 'WEB' } })
    expect(web).not.toBeNull()
    expect(web.canon).toBe('PROTESTANT')
    expect(web.reviewStatus).toBe('APPROVED')
    expect(web.isAvailable).toBe(true)
    expect(web.corpusSha256).toBe(WEB_CORPUS_SHA256)
  })

  it('still answers lookups', async () => {
    // Seeded here rather than assumed: the shared database may have been
    // truncated by an earlier suite, and this test is about the gate letting
    // an approved edition through, not about who seeded the corpus.
    await prisma.scriptureVerse.upsert({
      where: {
        translation_book_chapter_verse: {
          translation: 'WEB',
          book: 'Ephesians',
          chapter: 5,
          verse: 25,
        },
      },
      create: {
        translation: 'WEB',
        book: 'Ephesians',
        chapter: 5,
        verse: 25,
        text: 'Husbands, love your wives, even as Christ also loved the assembly',
        licenseNote: 'Public domain. World English Bible, eBible.org.',
      },
      update: {},
    })

    const verses = await corpus.lookupVerses([{ book: 'Ephesians', chapter: 5, verse: 25 }])
    expect(verses.get('Ephesians 5:25')).toContain('Husbands, love your wives')
  })
})

describe('approval gates availability', () => {
  it('REGRESSION: an unapproved edition cannot be made available', async () => {
    await expect(
      registerEdition(`T${Date.now() % 100000}A`, { approved: false, available: true })
    ).rejects.toThrow(/available_only_when_approved/)
  })

  it('REGRESSION: an approved edition with no recorded checksum cannot be made available', async () => {
    await expect(
      registerEdition(`T${Date.now() % 100000}B`, { sha: null, available: true })
    ).rejects.toThrow(/available_only_when_approved/)
  })

  it('allows availability once approved and checksummed', async () => {
    const code = `T${Date.now() % 100000}C`
    await registerEdition(code, { available: true })
    const row = await prisma.scriptureTranslation.findUnique({ where: { code } })
    expect(row.isAvailable).toBe(true)
  })

  it('refuses a canon this codebase does not know', async () => {
    await expect(registerEdition(`T${Date.now() % 100000}D`, { canon: 'GNOSTIC' })).rejects.toThrow(
      /canon_known/
    )
  })
})

describe('an unavailable edition returns nothing, never another text', () => {
  /**
   * Registers an edition that is NOT available and seeds a verse under it.
   *
   * The verse matters. An unavailable edition with no verses returns nothing
   * whether or not the gate exists, so a test written that way passes for the
   * wrong reason -- it did, until removing the gate left it green. The real
   * situation is a corpus that has been loaded and is awaiting approval, and
   * the only honest test is one where there IS text the gate must withhold.
   */
  async function loadedButUnapproved(code: string): Promise<void> {
    await registerEdition(code, { approved: false, available: false })
    await prisma.scriptureVerse.create({
      data: {
        translation: code,
        book: 'Ephesians',
        chapter: 5,
        verse: 25,
        text: 'Text from an edition nobody has approved.',
        licenseNote: 'Test edition.',
      },
    })
  }

  it('REGRESSION: lookupVerses withholds text that is present but unapproved', async () => {
    const code = `T${Date.now() % 100000}E`
    await loadedButUnapproved(code)

    // The row exists and would be found by a bare query.
    expect(await prisma.scriptureVerse.count({ where: { translation: code } })).toBe(1)

    const verses = await corpus.lookupVerses([{ book: 'Ephesians', chapter: 5, verse: 25 }], code)
    expect(verses.size).toBe(0)
  })

  it('REGRESSION: filterToCorpus permits no citation from a loaded but unapproved edition', async () => {
    const code = `T${Date.now() % 100000}F`
    await loadedButUnapproved(code)

    expect(await prisma.scriptureVerse.count({ where: { translation: code } })).toBe(1)
    expect(await corpus.filterToCorpus(['Ephesians 5:25'], code)).toEqual([])
  })

  // Approving the same edition makes its text readable, so the previous two
  // assertions are about the gate rather than about an empty table.
  it('releases the same text once the edition is approved', async () => {
    const code = `T${Date.now() % 100000}G`
    await loadedButUnapproved(code)
    expect((await corpus.lookupVerses([{ book: 'Ephesians', chapter: 5, verse: 25 }], code)).size).toBe(0)

    await prisma.scriptureTranslation.update({
      where: { code },
      data: { reviewStatus: 'APPROVED', corpusSha256: SHA, isAvailable: true },
    })

    const verses = await corpus.lookupVerses([{ book: 'Ephesians', chapter: 5, verse: 25 }], code)
    expect(verses.get('Ephesians 5:25')).toBe('Text from an edition nobody has approved.')
    expect(await corpus.filterToCorpus(['Ephesians 5:25'], code)).toEqual(['Ephesians 5:25'])
  })

  it('treats an edition nobody registered as unavailable', async () => {
    expect(await corpus.translationIsAvailable('NOPE')).toBe(false)
    expect(await corpus.lookupVerses([{ book: 'Ephesians', chapter: 5, verse: 25 }], 'NOPE')).toEqual(
      new Map()
    )
  })

  it('treats a blank edition code as unavailable rather than throwing', async () => {
    expect(await corpus.translationIsAvailable('')).toBe(false)
  })
})

describe('every stored verse names a registered edition', () => {
  // A typo in a seed script would otherwise create a second corpus nobody
  // declared: verses present, no row describing them, and lookups against the
  // intended code quietly returning nothing.
  it('REGRESSION: a verse cannot be stored under an unregistered translation', async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "scripture_verses" (id, translation, book, chapter, verse, text, "licenseNote")
         VALUES (gen_random_uuid(), 'WEBB', 'Ephesians', 5, 25, 'typo', 'n/a')`
      )
    ).rejects.toThrow(/scripture_verses_translation_fkey/)
  })

  it('refuses to delete an edition that still has verses', async () => {
    await expect(
      prisma.scriptureTranslation.delete({ where: { code: 'WEB' } })
    ).rejects.toThrow()
  })
})
