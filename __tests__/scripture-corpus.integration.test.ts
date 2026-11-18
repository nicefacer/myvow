/**
 * @jest-environment node
 */

/**
 * Verse lookup against the seeded corpus, against a real database.
 *
 * The dev database (`byhigm`) carries the full 31,098-verse corpus, but this
 * suite does not depend on it -- loading that many rows into `myvow_test`
 * would be slow and would couple this file to a seed step running first.
 * Instead it seeds the three fixture rows it needs in beforeAll and removes
 * exactly those rows in afterAll, so the suite is idempotent and safe to
 * re-run without truncating the table.
 *
 * DATABASE_URL is repointed at myvow_test before the module under test is
 * imported, because corpus.ts's `prisma` import constructs its PrismaClient
 * at import time.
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
const { lookupVerses, filterToCorpus } = require('@/lib/scripture/corpus')
const { normaliseCitation } = require('@/lib/scripture/citations')
const { prisma } = require('@/lib/prisma')
const { ensureWebEdition } = require('./helpers/web-edition')
/* eslint-enable @typescript-eslint/no-var-requires */

const FIXTURES = [
  {
    translation: 'WEB',
    book: 'Ephesians',
    chapter: 5,
    verse: 25,
    text: 'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,',
    licenseNote: 'World English Bible, public domain.',
  },
  {
    translation: 'WEB',
    book: 'Colossians',
    chapter: 3,
    verse: 13,
    text: 'bearing with one another, and forgiving each other, if any man has a complaint against any; even as Christ forgave you, so you also do.',
    licenseNote: 'World English Bible, public domain.',
  },
  {
    translation: 'WEB',
    book: 'Psalms',
    chapter: 46,
    verse: 10,
    text: '"Be still, and know that I am God. I will be exalted among the nations. I will be exalted on the earth."',
    licenseNote: 'World English Bible, public domain.',
  },
]

beforeAll(async () => {
  // The registry row these verses point at. A suite cannot assume the
  // migration's row survived whatever ran before it; see the helper.
  await ensureWebEdition(prisma)
  for (const fixture of FIXTURES) {
    await prisma.scriptureVerse.upsert({
      where: {
        translation_book_chapter_verse: {
          translation: fixture.translation,
          book: fixture.book,
          chapter: fixture.chapter,
          verse: fixture.verse,
        },
      },
      create: fixture,
      update: fixture,
    })
  }
})

afterAll(async () => {
  for (const fixture of FIXTURES) {
    await prisma.scriptureVerse.deleteMany({
      where: {
        translation: fixture.translation,
        book: fixture.book,
        chapter: fixture.chapter,
        verse: fixture.verse,
      },
    })
  }
  await prisma.$disconnect()
})

describe('lookupVerses', () => {
  it('returns the verse text for a real citation', async () => {
    const found = await lookupVerses([normaliseCitation('Ephesians 5:25')!])
    expect(found.get('Ephesians 5:25')).toContain('love your wives')
  })

  it('omits a citation that is not in the corpus', async () => {
    const found = await lookupVerses([normaliseCitation('Ephesians 99:1')!])
    expect(found.has('Ephesians 99:1')).toBe(false)
  })

  it('looks up several at once', async () => {
    const found = await lookupVerses([
      normaliseCitation('Ephesians 5:25')!,
      normaliseCitation('Colossians 3:13')!,
    ])
    expect(found.size).toBe(2)
    expect(found.get('Colossians 3:13')).toContain('forgiving each other')
  })

  it('returns an empty map for no citations without querying the database', async () => {
    const spy = jest.spyOn(prisma.scriptureVerse, 'findMany')
    const found = await lookupVerses([])
    expect(found.size).toBe(0)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('filterToCorpus', () => {
  it('keeps citations that exist', async () => {
    expect(await filterToCorpus(['Ephesians 5:25', 'Colossians 3:13'])).toEqual([
      'Ephesians 5:25',
      'Colossians 3:13',
    ])
  })

  // The hole this closes: a typo in a curated source would otherwise become a
  // citation the model is permitted to make.
  it('drops a citation that does not exist', async () => {
    expect(await filterToCorpus(['Ephesians 5:25', 'Ephesians 7:1'])).toEqual(['Ephesians 5:25'])
  })

  it('drops an unparseable entry', async () => {
    expect(await filterToCorpus(['not a citation'])).toEqual([])
  })

  it('returns empty for empty input without querying', async () => {
    expect(await filterToCorpus([])).toEqual([])
  })
})

export {}
