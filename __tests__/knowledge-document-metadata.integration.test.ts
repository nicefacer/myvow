/**
 * @jest-environment node
 */

// Makes this file a module; see __tests__/test-files-are-modules.test.ts.
export {}

/**
 * A library holds more than sermons.
 *
 * Two axes, kept apart deliberately. `sourceType` is what the pipeline must DO
 * -- transcribe audio, embed pasted text, extract a file -- and ingest.ts and
 * azure-pipeline.ts branch on it. `kind` is what the document IS, and nothing
 * branches on it. The plan folded both into one enum; a BOOK value there would
 * have said nothing about whether it arrived as a PDF or as pasted text, which
 * is the only thing the pipeline needs to know, and it would have fallen
 * through every branch.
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
const { makeIndexable } = require('./helpers/indexable-document')
const owner = require('@/lib/knowledge/owner')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function library(): Promise<{ churchId: string; ownerId: string }> {
  const church = await prisma.church.create({
    data: { name: `Lib ${suffix()}`, slug: `lib-${suffix()}` },
    select: { id: true },
  })
  return { churchId: church.id, ownerId: await owner.ownerForChurch(church.id) }
}

async function document(over: Record<string, unknown> = {}) {
  const { churchId, ownerId } = await library()
  return prisma.knowledgeDocument.create({
    data: {
      churchId,
      ownerId,
      title: `Doc ${suffix()}`,
      sourceType: 'TEXT',
      status: 'READY',
      ...over,
    },
  })
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('what a document is, and what the pipeline does with it', () => {
  it('defaults to a sermon, which is what every existing row is', async () => {
    const doc = await document()
    expect(doc.kind).toBe('SERMON')
  })

  it('holds a book, an article, a lecture and the rest', async () => {
    for (const kind of ['BOOK', 'ARTICLE', 'LECTURE', 'COUNSELING_MATERIAL', 'DEBATE', 'PAPER']) {
      const doc = await document({ kind })
      expect(doc.kind).toBe(kind)
    }
  })

  // The two axes are independent: a book can arrive as an extracted file, and
  // a lecture can arrive as a recording.
  it('lets kind and sourceType vary independently', async () => {
    const book = await document({ kind: 'BOOK', sourceType: 'DOCUMENT' })
    expect([book.kind, book.sourceType]).toEqual(['BOOK', 'DOCUMENT'])

    const lecture = await document({ kind: 'LECTURE', sourceType: 'AUDIO' })
    expect([lecture.kind, lecture.sourceType]).toEqual(['LECTURE', 'AUDIO'])
  })

  it('records an author, a publication date, pages, a language and topics', async () => {
    const doc = await document({
      kind: 'BOOK',
      sourceType: 'DOCUMENT',
      author: 'F. F. Bruce',
      publishedOn: new Date('1988-03-01'),
      pageCount: 532,
      language: 'en',
      topics: ['acts', 'church history'],
    })
    expect(doc.author).toBe('F. F. Bruce')
    expect(doc.pageCount).toBe(532)
    expect(doc.language).toBe('en')
    expect(doc.topics).toEqual(['acts', 'church history'])
  })
})

describe('a passage says where it is, once', () => {
  async function chunk(over: Record<string, unknown>) {
    const doc = await document()
    await makeIndexable(prisma, doc.id)
    return prisma.documentChunk.create({
      data: {
        documentId: doc.id,
        churchId: doc.churchId,
        ownerId: doc.ownerId,
        ordinal: 0,
        content: 'A passage.',
        ...over,
      },
    })
  }

  it('cites a page for a paginated document', async () => {
    expect((await chunk({ pageNumber: 42 })).pageNumber).toBe(42)
  })

  it('cites a timestamp for a recording', async () => {
    expect((await chunk({ startsAtSeconds: 905 })).startsAtSeconds).toBe(905)
  })

  // A passage came from ONE document, which is either paginated or recorded.
  // A row carrying both would make the citation ambiguous at the exact point
  // a member is told where to look.
  it('REGRESSION: refuses a passage that claims both a page and a timestamp', async () => {
    await expect(chunk({ pageNumber: 42, startsAtSeconds: 905 })).rejects.toThrow(
      /document_chunks_one_locator/
    )
  })

  it('allows a passage with neither, as pasted text has', async () => {
    const c = await chunk({})
    expect(c.pageNumber).toBeNull()
    expect(c.startsAtSeconds).toBeNull()
  })

  it('refuses a page number that is not a page', async () => {
    await expect(chunk({ pageNumber: 0 })).rejects.toThrow(/pageNumber_positive/)
    await expect(chunk({ pageNumber: -3 })).rejects.toThrow(/pageNumber_positive/)
  })
})

describe('page counts', () => {
  it('refuses a document of zero or fewer pages', async () => {
    await expect(document({ pageCount: 0 })).rejects.toThrow(/pageCount_positive/)
  })

  it('accepts no page count at all, as audio has none', async () => {
    const doc = await document({ sourceType: 'AUDIO' })
    expect(doc.pageCount).toBeNull()
  })
})
