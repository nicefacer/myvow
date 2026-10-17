/**
 * @jest-environment node
 */

/**
 * The route a member comes back through from the step-up code page.
 *
 * It is a GET that reopens closed conversations, so the whole question is what
 * it trusts. It must trust nothing in the request: only the step-up stamp on
 * the signed-in member's own row, which a remembered browser can never set.
 */
export {}

let mockSession: { user: { email: string } } | null = null

jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => mockSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { NextRequest } = require('next/server')
const { prisma } = require('@/lib/prisma')
const { GET } = require('@/app/api/chatrestore/resume/route')
const { REENTRY_WINDOW_MS } = require('@/lib/reentry')
const { mintTrustedDevice, checkTrustedDevice } = require('@/lib/trusted-device')
const { resumeUnlockPath } = require('@/lib/step-up-url')
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = `${Date.now()}-${Math.random().toString(36).slice(2)}`

let counter = 0

async function makeUser(label: string) {
  return prisma.user.create({
    data: {
      email: `resume-${label}-${counter++}-${RUN}@example.test`,
      password: 'x',
      firstName: 'Fixture',
      lastName: 'Person',
      role: 'MEMBER',
      isActive: true,
    },
    select: { id: true, email: true },
  })
}

async function lockedThread(userId: string) {
  return prisma.aiConversation.create({
    data: { userId, status: 'LOCKED_BY_SAFETY', suspendedAt: new Date() },
    select: { id: true },
  })
}

async function statusOf(id: string) {
  return (await prisma.aiConversation.findUnique({ where: { id }, select: { status: true } }))!.status
}

function call(search: string) {
  return GET(new NextRequest(`http://localhost:3000/api/chatrestore/resume${search}`))
}

function location(res: Response) {
  return new URL(res.headers.get('location')!, 'http://localhost:3000')
}

afterEach(() => {
  mockSession = null
})

describe('GET /api/chatrestore/resume', () => {
  it('reopens a locked thread after a fresh step-up code, and returns her to the page', async () => {
    const user = await makeUser('fresh')
    const thread = await lockedThread(user.id)
    await prisma.user.update({ where: { id: user.id }, data: { stepUpVerifiedAt: new Date() } })
    mockSession = { user: { email: user.email } }

    const res = await call(`?to=${encodeURIComponent('/client/dashboard/chatrestore')}`)

    expect(await statusOf(thread.id)).toBe('ACTIVE')
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(location(res).pathname).toBe('/client/dashboard/chatrestore')
  })

  it('does nothing the second time: the code is spent by the first reopening', async () => {
    const user = await makeUser('replay')
    const thread = await lockedThread(user.id)
    await prisma.user.update({ where: { id: user.id }, data: { stepUpVerifiedAt: new Date() } })
    mockSession = { user: { email: user.email } }

    await call('?to=%2Fchatrestore%2Fchat')
    expect(await statusOf(thread.id)).toBe('ACTIVE')

    // The safety pipeline locks it again by a path that leaves the stamp alone;
    // a replayed link, a stale tab or a cross-site navigation must not lift it.
    await prisma.aiConversation.update({ where: { id: thread.id }, data: { status: 'LOCKED_BY_SAFETY' } })
    await call('?to=%2Fchatrestore%2Fchat')
    expect(await statusOf(thread.id)).toBe('LOCKED_BY_SAFETY')
  })

  it('does not let a code entered before a safety lock lift that lock', async () => {
    const { lockConversationForSafety } = require('@/lib/panic')
    const user = await makeUser('prelock')
    await prisma.user.update({
      where: { id: user.id },
      data: { stepUpVerifiedAt: new Date(Date.now() - 2 * 60 * 1000) },
    })
    const thread = await prisma.aiConversation.create({ data: { userId: user.id }, select: { id: true } })
    await lockConversationForSafety(user.id, thread.id)
    mockSession = { user: { email: user.email } }

    await call('?to=%2Fchatrestore%2Fchat')
    expect(await statusOf(thread.id)).toBe('LOCKED_BY_SAFETY')
  })

  it('leaves the thread closed when no code was entered, but still sends her back to the lock', async () => {
    const user = await makeUser('nocode')
    const thread = await lockedThread(user.id)
    mockSession = { user: { email: user.email } }

    const res = await call(`?to=${encodeURIComponent('/chatrestore/chat')}`)

    expect(await statusOf(thread.id)).toBe('LOCKED_BY_SAFETY')
    expect(location(res).pathname).toBe('/chatrestore/chat')
  })

  it('leaves the thread closed when the code is older than the window', async () => {
    const user = await makeUser('stale')
    const thread = await lockedThread(user.id)
    await prisma.user.update({
      where: { id: user.id },
      data: { stepUpVerifiedAt: new Date(Date.now() - REENTRY_WINDOW_MS - 60_000) },
    })
    mockSession = { user: { email: user.email } }

    await call('?to=%2Fchatrestore%2Fchat')
    expect(await statusOf(thread.id)).toBe('LOCKED_BY_SAFETY')
  })

  // The invariant of the whole slice, at the one door that reopens counseling.
  it('is not satisfied by a remembered browser', async () => {
    const user = await makeUser('device')
    const thread = await lockedThread(user.id)
    const token = await mintTrustedDevice(user.id, null)
    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(true)
    mockSession = { user: { email: user.email } }

    await call('?to=%2Fchatrestore%2Fchat')
    expect(await statusOf(thread.id)).toBe('LOCKED_BY_SAFETY')
  })

  it('reopens only the signed-in member, never anyone else', async () => {
    const mine = await makeUser('mine')
    const theirs = await makeUser('theirs')
    const theirThread = await lockedThread(theirs.id)
    await prisma.user.update({ where: { id: mine.id }, data: { stepUpVerifiedAt: new Date() } })
    mockSession = { user: { email: mine.email } }

    await call('?to=%2F')
    expect(await statusOf(theirThread.id)).toBe('LOCKED_BY_SAFETY')
  })

  it('reopens nothing and signs nobody in without a session', async () => {
    const user = await makeUser('anon')
    const thread = await lockedThread(user.id)
    await prisma.user.update({ where: { id: user.id }, data: { stepUpVerifiedAt: new Date() } })

    const res = await call('?to=%2Fchatrestore%2Fchat')

    expect(await statusOf(thread.id)).toBe('LOCKED_BY_SAFETY')
    expect(location(res).pathname).toBe('/auth/c/login')
  })

  describe('where it sends her', () => {
    async function destinationFor(to: string | null) {
      const user = await makeUser('dest')
      mockSession = { user: { email: user.email } }
      const res = await call(to === null ? '' : `?to=${encodeURIComponent(to)}`)
      return location(res)
    }

    it.each([
      ['an off-origin URL', 'https://evil.example/x'],
      ['a protocol-relative URL', '//evil.example/x'],
      ['a backslash host', `/${String.fromCharCode(92)}evil.example`],
      ['another API route', '/api/chatrestore/panic'],
      ['this route itself', '/api/chatrestore/resume?to=%2F'],
    ])('falls back to the site root for %s', async (_label, to) => {
      const dest = await destinationFor(to)
      expect(dest.origin).toBe('http://localhost:3000')
      expect(dest.pathname).toBe('/')
    })

    it('falls back to the site root when there is no target', async () => {
      expect((await destinationFor(null)).pathname).toBe('/')
    })

    it('honours exactly what resumeUnlockPath builds', async () => {
      const built = new URL(resumeUnlockPath('/app'), 'http://localhost:3000')
      const user = await makeUser('built')
      mockSession = { user: { email: user.email } }
      const res = await call(built.search)
      expect(location(res).pathname).toBe('/app')
    })
  })
})
