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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { GET, POST } = require('@/app/api/blog/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(url: string, body?: unknown) {
  return new Request(url, body ? { method: 'POST', body: JSON.stringify(body) } : undefined) as any
}

async function makeUser(role = 'MEMBER') {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `blog-${suffix}@test.invalid`, firstName: 'Blog', lastName: 'Test', role },
    select: { id: true, email: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => { currentSession = null })

describe('BlogPost audience', () => {
  it('a COMMUNITY post publishes immediately and is excluded from the default (PUBLIC) feed', async () => {
    const u = await makeUser()
    currentSession = { user: { id: u.id, email: u.email, role: 'MEMBER' } }

    const title = `Community post ${Date.now()}`
    const createRes = await POST(req('http://localhost/api/blog', {
      title, content: 'Body text', audience: 'COMMUNITY',
    }))
    expect(createRes.status).toBe(201)
    const created = await createRes.json()
    expect(created.post.status).toBe('PUBLISHED')
    expect(created.post.audience).toBe('COMMUNITY')

    // Default (public) feed excludes it.
    const publicRes = await GET(req('http://localhost/api/blog?limit=50'))
    const publicBody = await publicRes.json()
    expect(publicBody.posts.some((p: any) => p.title === title)).toBe(false)

    // The community feed (authenticated) includes it.
    const communityRes = await GET(req('http://localhost/api/blog?audience=COMMUNITY&limit=50'))
    const communityBody = await communityRes.json()
    expect(communityBody.posts.some((p: any) => p.title === title)).toBe(true)
  })

  it('a PUBLIC post from a non-admin lands PENDING_APPROVAL, not immediately live', async () => {
    const u = await makeUser()
    currentSession = { user: { id: u.id, email: u.email, role: 'MEMBER' } }

    const createRes = await POST(req('http://localhost/api/blog', {
      title: `Public post ${Date.now()}`, content: 'Body text', audience: 'PUBLIC',
    }))
    const created = await createRes.json()
    expect(created.post.status).toBe('PENDING_APPROVAL')
    expect(created.post.audience).toBe('PUBLIC')
  })

  it('the community feed 401s when unauthenticated', async () => {
    currentSession = null
    const res = await GET(req('http://localhost/api/blog?audience=COMMUNITY'))
    expect(res.status).toBe(401)
  })

  it('?mine=1 returns the caller\'s own posts regardless of status/audience', async () => {
    const u = await makeUser()
    currentSession = { user: { id: u.id, email: u.email, role: 'MEMBER' } }
    await POST(req('http://localhost/api/blog', { title: `Mine A ${Date.now()}`, content: 'x', audience: 'COMMUNITY' }))
    await POST(req('http://localhost/api/blog', { title: `Mine B ${Date.now()}`, content: 'x', audience: 'PUBLIC' }))

    const res = await GET(req('http://localhost/api/blog?mine=1'))
    const body = await res.json()
    expect(body.posts.length).toBeGreaterThanOrEqual(2)
  })
})
