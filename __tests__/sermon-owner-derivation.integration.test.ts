/**
 * @jest-environment node
 */

// Makes this file a module; see __tests__/test-files-are-modules.test.ts.
export {}

/**
 * A chunk's owner is its sermon's owner, whoever writes it.
 *
 * document_chunks.ownerId is denormalised so the tenancy filter never depends on
 * a join written correctly at a call site. Denormalisation normally has to be
 * maintained by every writer -- and the app is not the only writer here.
 * azure_functions/sermon_ingestion inserts passages directly, with its own
 * database role, and its INSERT names ("id","documentId","churchId","ordinal",
 * "content","embedding") and nothing else. A column maintained by convention
 * would be NULL in exactly the rows the filter protects.
 *
 * So the document_chunks_owner_derived trigger derives it. These tests write
 * through raw SQL, the way that Function does, rather than through Prisma, so
 * they exercise the path the app does not control.
 *
 * The trigger is raw SQL: invisible to schema.prisma and to
 * `prisma migrate diff`, so nothing regenerates it and nothing but a test
 * proves it is still there.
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
const ownerLib = require('@/lib/knowledge/owner')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeChurchWithSermon(): Promise<{
  churchId: string
  ownerId: string
  sermonId: string
}> {
  const church = await prisma.church.create({
    data: { name: `Church ${suffix()}`, slug: `ch-${suffix()}` },
    select: { id: true },
  })
  const ownerId = await ownerLib.ownerForChurch(church.id)
  const sermon = await prisma.knowledgeDocument.create({
    data: {
      churchId: church.id,
      ownerId,
      title: `Sermon ${suffix()}`,
      sourceType: 'TEXT',
      status: 'READY',
    },
    select: { id: true },
  })
  await makeIndexable(prisma, sermon.id)
  return { churchId: church.id, ownerId, sermonId: sermon.id }
}

/** Inserts a chunk the way the Azure Function does: raw SQL, no ownerId. */
async function insertChunkLikeTheFunction(
  sermonId: string,
  churchId: string,
  ordinal: number
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "document_chunks" ("id", "documentId", "churchId", "ordinal", "content")
     VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, 'passage')`,
    sermonId,
    churchId,
    ordinal
  )
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('document_chunks_owner_derived', () => {
  it("fills in a writer's omitted ownerId from the sermon", async () => {
    const { sermonId, churchId, ownerId } = await makeChurchWithSermon()

    await insertChunkLikeTheFunction(sermonId, churchId, 0)

    const chunks = await prisma.documentChunk.findMany({ where: { documentId: sermonId } })
    expect(chunks).toHaveLength(1)
    expect(chunks[0].ownerId).toBe(ownerId)
  })

  // The failure this prevents is a cross-tenant write: a chunk filed under a
  // library that is not its sermon's, which retrieval would then serve to the
  // wrong tenant.
  it("REGRESSION: refuses a chunk claiming another library's owner", async () => {
    const a = await makeChurchWithSermon()
    const b = await makeChurchWithSermon()

    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "document_chunks" ("id", "documentId", "churchId", "ordinal", "content", "ownerId")
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 0, 'passage', $3::uuid)`,
        a.sermonId,
        a.churchId,
        b.ownerId
      )
    ).rejects.toThrow(/does not match document/)

    expect(await prisma.documentChunk.count({ where: { documentId: a.sermonId } })).toBe(0)
  })

  it('accepts a supplied ownerId that agrees with the sermon', async () => {
    const { sermonId, churchId, ownerId } = await makeChurchWithSermon()

    await prisma.$executeRawUnsafe(
      `INSERT INTO "document_chunks" ("id", "documentId", "churchId", "ordinal", "content", "ownerId")
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 0, 'passage', $3::uuid)`,
      sermonId,
      churchId,
      ownerId
    )

    const chunks = await prisma.documentChunk.findMany({ where: { documentId: sermonId } })
    expect(chunks[0].ownerId).toBe(ownerId)
  })

  // An UPDATE that re-points a chunk at another sermon must move its owner
  // with it, or the chunk keeps a stale owner and leaks.
  it('REGRESSION: re-pointing a chunk at another sermon moves its owner', async () => {
    const a = await makeChurchWithSermon()
    const b = await makeChurchWithSermon()
    await insertChunkLikeTheFunction(a.sermonId, a.churchId, 0)
    const chunk = await prisma.documentChunk.findFirst({ where: { documentId: a.sermonId } })

    await prisma.$executeRawUnsafe(
      `UPDATE "document_chunks" SET "documentId" = $1::uuid WHERE "id" = $2::uuid`,
      b.sermonId,
      chunk.id
    )

    const moved = await prisma.documentChunk.findUnique({ where: { id: chunk.id } })
    expect(moved.ownerId).toBe(b.ownerId)
    expect(moved.ownerId).not.toBe(a.ownerId)
  })

  it('refuses a chunk whose sermon does not exist', async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "document_chunks" ("id", "documentId", "churchId", "ordinal", "content")
         VALUES (gen_random_uuid(), '11111111-0000-4000-8000-00000000dead'::uuid,
                 '22222222-0000-4000-8000-00000000beef'::uuid, 0, 'orphan')`
      )
      // Two triggers guard this table and Postgres fires them in name order,
      // so document_chunks_indexing_permitted answers before
      // document_chunks_owner_derived gets the chance. Both refusals are
      // correct; the test asserts the row is refused, not which guard spoke
      // first, because the order is Postgres's business and not a property
      // worth pinning.
    ).rejects.toThrow(/has no ownerId|violates foreign key|does not exist/)
  })
})

describe('ownerId on sermons', () => {
  it('createSermon-shaped writes carry the church owner', async () => {
    const { sermonId, ownerId } = await makeChurchWithSermon()
    const sermon = await prisma.knowledgeDocument.findUnique({ where: { id: sermonId } })
    expect(sermon.ownerId).toBe(ownerId)
  })

  // Scoped to this test's own sermon, deliberately. A scan of the whole table
  // would also see rows another suite manufactured on purpose -- the backstop
  // test in sermon-search.integration.test.ts disables the trigger to create
  // exactly such a row -- and would fail for a reason that has nothing to do
  // with the writer under test.
  it('a chunk and its sermon never disagree', async () => {
    const { sermonId, churchId } = await makeChurchWithSermon()
    await insertChunkLikeTheFunction(sermonId, churchId, 0)

    const disagreeing = await prisma.$queryRawUnsafe(
      `SELECT c."id" FROM "document_chunks" c
       JOIN "knowledge_documents" s ON s."id" = c."documentId"
       WHERE c."ownerId" <> s."ownerId" AND c."documentId" = $1::uuid`,
      sermonId
    )
    expect(disagreeing).toHaveLength(0)
  })
})
