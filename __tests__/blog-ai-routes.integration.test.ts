/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/ai/agents', () => {
  const actual = jest.requireActual('@/lib/ai/agents')
  return { ...actual, writeBlogArticle: jest.fn() }
})
jest.mock('@/lib/ai/images', () => ({
  generateBlogImage: jest.fn(),
  isImageGenConfigured: jest.fn(() => true),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { prisma } = require('@/lib/prisma')
const { writeBlogArticle } = require('@/lib/ai/agents')
const { generateBlogImage } = require('@/lib/ai/images')
const { __setObjectStoreForTests, ObjectStoreError } = require('@/lib/storage/object-store')
const { createUpload, MediaError } = require('@/lib/storage/media-service')
const { POST: writeRoute } = require('@/app/api/blog/ai/write/route')
const { POST: imageRoute } = require('@/app/api/blog/ai/image/route')
const { GET: mediaRoute } = require('@/app/api/media/objects/[mediaId]/route')
/* eslint-enable @typescript-eslint/no-var-requires */

function uniq() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
function jsonReq(body?: unknown) {
  return new Request('http://localhost/api/blog/ai', {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as any
}

async function makeUser(paid: boolean) {
  const user = await prisma.user.create({
    data: { email: `bai-${uniq()}@test.invalid`, firstName: 'Bai', lastName: 'Test' },
    select: { id: true, email: true },
  })
  if (paid) await prisma.covenantSubscription.create({ data: { userId: user.id, tier: 'STANDER', status: 'ACTIVE' } })
  return user
}
const as = (u: { id: string; email: string } | null) => {
  currentSession = u ? { user: { id: u.id, email: u.email } } : null
}

const stored = new Map<string, { contentType: string; bytes: Uint8Array }>()
const fakeStore = {
  presignPut: jest.fn(async () => 'https://store/put?sig'),
  presignGet: jest.fn(async ({ key }: { key: string }) => `https://store/get/${key}?sig`),
  head: jest.fn(async () => null),
  getBytes: jest.fn(async () => new Uint8Array()),
  putBytes: jest.fn(async ({ key, contentType, bytes }: any) => {
    stored.set(key, { contentType, bytes })
  }),
  delete: jest.fn(async () => undefined),
}

const WRITE_BODY = { topic: 'Forgiveness in marriage', articleType: 'Devotional', wordCountTarget: 400 }
const savedEnv = { w: process.env.BLOG_AI_DAILY_WRITES, i: process.env.BLOG_AI_DAILY_IMAGES }

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
  __setObjectStoreForTests(fakeStore)
})
afterAll(async () => {
  __setObjectStoreForTests(null)
  if (savedEnv.w === undefined) delete process.env.BLOG_AI_DAILY_WRITES
  else process.env.BLOG_AI_DAILY_WRITES = savedEnv.w
  if (savedEnv.i === undefined) delete process.env.BLOG_AI_DAILY_IMAGES
  else process.env.BLOG_AI_DAILY_IMAGES = savedEnv.i
  await prisma.$disconnect()
})
beforeEach(() => {
  currentSession = null
  stored.clear()
  jest.clearAllMocks()
  delete process.env.BLOG_AI_DAILY_WRITES
  delete process.env.BLOG_AI_DAILY_IMAGES
  writeBlogArticle.mockResolvedValue({ title: 'Grace Wins', content: 'Body text' })
  generateBlogImage.mockResolvedValue({ bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), contentType: 'image/png' })
})

describe('POST /api/blog/ai/write', () => {
  it('401 when signed out', async () => {
    const res = await writeRoute(jsonReq(WRITE_BODY))
    expect(res.status).toBe(401)
    expect(writeBlogArticle).not.toHaveBeenCalled()
  })

  it('FREE user is denied with the upgrade shape and the model is not called', async () => {
    const u = await makeUser(false)
    as(u)
    const res = await writeRoute(jsonReq(WRITE_BODY))
    expect(res.status).toBe(402)
    const body = await res.json()
    expect(body).toMatchObject({ ok: false, feature: 'ai_content', requiredPlan: 'STANDER' })
    expect(writeBlogArticle).not.toHaveBeenCalled()
  })

  it('STANDER gets { title, content }', async () => {
    const u = await makeUser(true)
    as(u)
    const res = await writeRoute(jsonReq(WRITE_BODY))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ title: 'Grace Wins', content: 'Body text' })
    expect(writeBlogArticle).toHaveBeenCalledWith({
      topic: 'Forgiveness in marriage',
      articleType: 'Devotional',
      wordCountTarget: 400,
    })
  })

  it('400 on an invalid body (and it does not spend quota)', async () => {
    process.env.BLOG_AI_DAILY_WRITES = '1'
    const u = await makeUser(true)
    as(u)
    expect((await writeRoute(jsonReq({ topic: 'x' }))).status).toBe(400)
    expect((await writeRoute(jsonReq({ ...WRITE_BODY, articleType: 'Nope' }))).status).toBe(400)
    expect((await writeRoute(jsonReq(WRITE_BODY))).status).toBe(200)
  })

  it('503 when the writer returns nothing (no key / failure)', async () => {
    writeBlogArticle.mockResolvedValue({ title: '', content: '' })
    const u = await makeUser(true)
    as(u)
    const res = await writeRoute(jsonReq(WRITE_BODY))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'AI is not available' })
  })

  it('429 once the daily write quota is used', async () => {
    process.env.BLOG_AI_DAILY_WRITES = '2'
    const u = await makeUser(true)
    as(u)
    expect((await writeRoute(jsonReq(WRITE_BODY))).status).toBe(200)
    expect((await writeRoute(jsonReq(WRITE_BODY))).status).toBe(200)
    expect((await writeRoute(jsonReq(WRITE_BODY))).status).toBe(429)
    // another user is unaffected
    const other = await makeUser(true)
    as(other)
    expect((await writeRoute(jsonReq(WRITE_BODY))).status).toBe(200)
  })
})

describe('POST /api/blog/ai/image', () => {
  it('401 when signed out', async () => {
    expect((await imageRoute(jsonReq({ prompt: 'a sunrise over a field' }))).status).toBe(401)
    expect(generateBlogImage).not.toHaveBeenCalled()
  })

  it('FREE user is denied', async () => {
    const u = await makeUser(false)
    as(u)
    const res = await imageRoute(jsonReq({ prompt: 'a sunrise over a field' }))
    expect(res.status).toBe(402)
    expect(generateBlogImage).not.toHaveBeenCalled()
  })

  it('STANDER: stores the bytes in the object store and returns an author-owned READY mediaId', async () => {
    const u = await makeUser(true)
    as(u)
    const res = await imageRoute(jsonReq({ prompt: 'a sunrise\u0000 over\n\n a field' }))
    expect(res.status).toBe(200)
    const { mediaId } = await res.json()
    expect(generateBlogImage).toHaveBeenCalledWith('a sunrise over a field')
    const row = await prisma.mediaObject.findUnique({ where: { id: mediaId } })
    expect(row).toMatchObject({
      ownerUserId: u.id,
      purpose: 'blog-ai-image',
      scopeId: u.id.toLowerCase(),
      status: 'READY',
      contentType: 'image/png',
      sizeBytes: 7,
    })
    expect(row.key).toMatch(/^blog-images\/.+\.png$/)
    expect(stored.get(row.key)?.contentType).toBe('image/png')
    expect(stored.get(row.key)?.bytes.byteLength).toBe(7)
  })

  it('503 when no image is produced, and no media row is left', async () => {
    generateBlogImage.mockResolvedValue(null)
    const u = await makeUser(true)
    as(u)
    const res = await imageRoute(jsonReq({ prompt: 'a sunrise over a field' }))
    expect(res.status).toBe(503)
    expect(await prisma.mediaObject.count({ where: { ownerUserId: u.id } })).toBe(0)
  })

  it('removes the row and reports a storage failure when the put fails', async () => {
    fakeStore.putBytes.mockRejectedValueOnce(new ObjectStoreError('upload', 500))
    const u = await makeUser(true)
    as(u)
    const res = await imageRoute(jsonReq({ prompt: 'a sunrise over a field' }))
    expect(res.status).toBe(502)
    expect(await prisma.mediaObject.count({ where: { ownerUserId: u.id } })).toBe(0)
  })

  it('429 once the daily image quota is used', async () => {
    process.env.BLOG_AI_DAILY_IMAGES = '1'
    const u = await makeUser(true)
    as(u)
    expect((await imageRoute(jsonReq({ prompt: 'a sunrise over a field' }))).status).toBe(200)
    expect((await imageRoute(jsonReq({ prompt: 'a sunrise over a field' }))).status).toBe(429)
  })
})

describe('blog-ai-image reads', () => {
  async function makeImage(status: 'READY' | 'PENDING') {
    const u = await makeUser(true)
    const id = crypto.randomUUID()
    await prisma.mediaObject.create({
      data: {
        id,
        ownerUserId: u.id,
        purpose: 'blog-ai-image',
        scopeId: u.id.toLowerCase(),
        key: `blog-images/${u.id.toLowerCase()}/${id}.png`,
        contentType: 'image/png',
        sizeBytes: 7,
        originalName: 'ai-image',
        status,
      },
    })
    return id
  }
  const params = (mediaId: string) => ({ params: Promise.resolve({ mediaId }) })

  it('a signed-out viewer can read a READY blog-ai-image (302 to a signed URL)', async () => {
    const id = await makeImage('READY')
    currentSession = null
    const res = await mediaRoute(new Request(`http://localhost/api/media/objects/${id}`), params(id))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toContain('https://store/get/blog-images/')
  })

  it('a non-READY blog-ai-image is still not readable', async () => {
    const id = await makeImage('PENDING')
    const res = await mediaRoute(new Request(`http://localhost/api/media/objects/${id}`), params(id))
    expect(res.status).toBe(404)
  })
})

describe('author-scope upload gate (blog-ai-image)', () => {
  const meta = { purpose: 'blog-ai-image', contentType: 'image/png', sizeBytes: 100, originalName: 'x.png' }

  it('allows the author to upload into their own scope, case-insensitively', async () => {
    const u = await makeUser(true)
    const actor = { userId: u.id, role: 'MEMBER' }
    await expect(createUpload(actor, { ...meta, scopeId: u.id }, fakeStore)).resolves.toMatchObject({
      mediaId: expect.any(String),
    })
    await expect(createUpload(actor, { ...meta, scopeId: u.id.toUpperCase() }, fakeStore)).resolves.toMatchObject({
      mediaId: expect.any(String),
    })
  })

  it("rejects another user's scope with a 404 MediaError", async () => {
    const a = await makeUser(true)
    const b = await makeUser(true)
    const actor = { userId: a.id, role: 'MEMBER' }
    const err = await createUpload(actor, { ...meta, scopeId: b.id }, fakeStore).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(MediaError)
    expect((err as any).status).toBe(404)
  })
})
