/**
 * @jest-environment node
 */

const getServerSession = jest.fn()
const deliverCode = jest.fn()
// The cookies the "browser" sends to the device-check route.
const cookieJar: Record<string, string> = {}

jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth-code-delivery', () => ({
  deliverCode: (...a: unknown[]) => deliverCode(...a),
}))
jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name in cookieJar ? { name, value: cookieJar[name] } : undefined),
  }),
}))

import { prisma } from '@/lib/prisma'
import * as deviceCheckModule from '@/app/api/auth/device/check/route'
import { POST as requestCode } from '@/app/api/auth/code/request/route'
import { POST as verifyCodeRoute } from '@/app/api/auth/code/verify/route'
import { POST as deviceCheck } from '@/app/api/auth/device/check/route'
import { hashCode } from '@/lib/auth-code'
import { TRUSTED_DEVICE_COOKIE } from '@/lib/trusted-device'

const db = prisma

async function makeUser() {
  return prisma.user.create({
    data: {
      email: `routes-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
      password: 'x',
      firstName: 'Fixture',
      lastName: 'Person',
      role: 'MEMBER',
      isActive: true,
    },
    select: { id: true },
  })
}

function post(body: unknown) {
  return new Request('http://localhost/api/auth/code/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function verifyReq(body: unknown) {
  return new Request('http://localhost/api/auth/code/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 Chrome/120.0 Safari/537.36' },
    body: JSON.stringify(body),
  })
}

/** The plaintext the request route most recently handed to the delivery module. */
function sentCode(): string {
  const calls = deliverCode.mock.calls
  return (calls[calls.length - 1][0] as { code: string }).code
}

/** A six-digit code that is certainly not `code`. */
function otherThan(code: string): string {
  return code === '000000' ? '111111' : '000000'
}

/** The device cookie a response set, or null. */
function deviceCookieOf(res: Response): string | null {
  const header = res.headers.get('set-cookie')
  if (!header) return null
  const match = header.match(new RegExp(`${TRUSTED_DEVICE_COOKIE}=([^;]+)`))
  return match ? match[1] : null
}

beforeEach(() => {
  jest.clearAllMocks()
  for (const k of Object.keys(cookieJar)) delete cookieJar[k]
  process.env.AUTH_TRUSTED_DEVICE_DAYS = '30'
  deliverCode.mockResolvedValue({ channels: ['email'] })
})

describe('POST /api/auth/code/request', () => {
  it('refuses an unauthenticated caller', async () => {
    getServerSession.mockResolvedValue(null)
    const res = await requestCode(post({ purpose: 'LOGIN' }))
    expect(res.status).toBe(401)
    expect(deliverCode).not.toHaveBeenCalled()
  })

  it('issues and delivers a code for a signed-in member', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })

    const res = await requestCode(post({ purpose: 'LOGIN' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.sent).toBe(true)
    expect(typeof body.expiresAt).toBe('string')
    expect(body.channels).toEqual(['email'])
    expect(deliverCode).toHaveBeenCalledTimes(1)
    // Delivery is addressed by the session's userId, never by anything sent.
    expect(deliverCode.mock.calls[0][0]).toMatchObject({ userId: user.id, purpose: 'LOGIN' })
  })

  // The code must never come back over the wire.
  it('never returns the code in the response body', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    const res = await requestCode(post({ purpose: 'LOGIN' }))
    const text = JSON.stringify(await res.json())

    const row = await db.authCode.findFirst({ where: { userId: user.id } })
    const sent = sentCode()
    expect(row!.codeHash).toBe(hashCode(sent))
    expect(text).not.toContain(sent)
  })

  it('refuses a purpose it does not recognise', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    const res = await requestCode(post({ purpose: 'WALLET' }))
    expect(res.status).toBe(400)
    expect(deliverCode).not.toHaveBeenCalled()
  })

  it('answers 403 for a deactivated account and sends nothing', async () => {
    const user = await makeUser()
    await db.user.update({ where: { id: user.id }, data: { isActive: false } })
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    const res = await requestCode(post({ purpose: 'LOGIN' }))
    expect(res.status).toBe(403)
    expect(deliverCode).not.toHaveBeenCalled()
  })

  // Delivery failure must not read as success, and must not be a bare 500.
  it('answers 503 with an actionable message and consumes the code when delivery fails', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    // A provider error that echoes the message body back is the realistic
    // shape of a leak, so the failure carries the very code that was issued.
    deliverCode.mockImplementation(async (args: { code: string }) => {
      throw new Error(`provider rejected message body "Your code is ${args.code}"`)
    })
    const spies = (['error', 'warn', 'log', 'info'] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation(() => undefined)
    )

    try {
      const res = await requestCode(post({ purpose: 'LOGIN' }))
      expect(res.status).toBe(503)
      expect((await res.json()).error).toMatch(/could not send your code/i)

      const live = await db.authCode.findFirst({
        where: { userId: user.id, consumedAt: null },
      })
      expect(live).toBeNull()

      // The failure is logged (so an operator can see why), but never with
      // the code in it, on any console channel.
      const sent = sentCode()
      expect(sent).toMatch(/^[0-9]{6}$/)
      expect(spies[0]).toHaveBeenCalled()
      const everythingLogged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls))
      expect(everythingLogged).toContain('provider rejected message body')
      expect(everythingLogged).not.toContain(sent)
    } finally {
      spies.forEach((spy) => spy.mockRestore())
    }
  })

  // rateLimit is politeness only (in-memory, per-process, racy); the real
  // attempt cap is in the database. This only checks the route wires it up.
  it('answers 429 once one account has asked five times in the window', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    for (let i = 0; i < 5; i++) {
      expect((await requestCode(post({ purpose: 'LOGIN' }))).status).toBe(200)
    }
    expect((await requestCode(post({ purpose: 'LOGIN' }))).status).toBe(429)
  })
})

describe('POST /api/auth/code/verify', () => {
  it('refuses an unauthenticated caller', async () => {
    getServerSession.mockResolvedValue(null)
    expect((await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: '123456' }))).status).toBe(401)
  })

  it('verifies the code the request route sent and stamps loginVerifiedAt', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    await requestCode(post({ purpose: 'LOGIN' }))

    const res = await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: sentCode() }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ verified: true })

    const after = await db.user.findUnique({ where: { id: user.id }, select: { loginVerifiedAt: true } })
    expect(after!.loginVerifiedAt).not.toBeNull()
  })

  it('explains a wrong code without saying whether a code exists', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    await requestCode(post({ purpose: 'LOGIN' }))

    const res = await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: otherThan(sentCode()) }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.verified).toBe(false)
    expect(body.reason).toBe('mismatch')
    expect(body.error).toMatch(/did not match/i)
  })

  it('refuses a malformed body rather than throwing', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    expect((await verifyCodeRoute(verifyReq({ purpose: 'LOGIN' }))).status).toBe(400)
    expect((await verifyCodeRoute(verifyReq({}))).status).toBe(400)
  })

  it('does not accept another members code, whatever the body claims', async () => {
    const owner = await makeUser()
    const other = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: owner.id } })
    await requestCode(post({ purpose: 'LOGIN' }))
    const ownersCode = sentCode()

    getServerSession.mockResolvedValue({ user: { id: other.id } })
    // A userId smuggled into the body is ignored: the session decides.
    const res = await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: ownersCode, userId: owner.id }))
    expect(res.status).toBe(400)
    const after = await db.user.findUnique({ where: { id: owner.id }, select: { loginVerifiedAt: true } })
    expect(after!.loginVerifiedAt).toBeNull()
  })

  describe('trusting the browser', () => {
    it('sets the device cookie for a LOGIN code when asked to remember', async () => {
      const user = await makeUser()
      getServerSession.mockResolvedValue({ user: { id: user.id } })
      await requestCode(post({ purpose: 'LOGIN' }))

      const res = await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: sentCode(), remember: true }))
      expect(res.status).toBe(200)
      expect(deviceCookieOf(res)).toMatch(/^[0-9a-f]{64}$/)
      expect(res.headers.get('set-cookie')).toMatch(/HttpOnly/i)
      expect(await db.trustedDevice.count({ where: { userId: user.id } })).toBe(1)
    })

    it('sets no cookie when the member did not ask to remember', async () => {
      const user = await makeUser()
      getServerSession.mockResolvedValue({ user: { id: user.id } })
      await requestCode(post({ purpose: 'LOGIN' }))

      const res = await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: sentCode() }))
      expect(res.status).toBe(200)
      expect(deviceCookieOf(res)).toBeNull()
      expect(await db.trustedDevice.count({ where: { userId: user.id } })).toBe(0)
    })

    it('never trusts a browser on a STEP_UP code, even when asked', async () => {
      const user = await makeUser()
      getServerSession.mockResolvedValue({ user: { id: user.id } })
      await requestCode(post({ purpose: 'STEP_UP' }))

      const res = await verifyCodeRoute(verifyReq({ purpose: 'STEP_UP', code: sentCode(), remember: true }))
      expect(res.status).toBe(200)
      expect(deviceCookieOf(res)).toBeNull()
      expect(await db.trustedDevice.count({ where: { userId: user.id } })).toBe(0)
    })

    it('does not trust a browser when the code was wrong', async () => {
      const user = await makeUser()
      getServerSession.mockResolvedValue({ user: { id: user.id } })
      await requestCode(post({ purpose: 'LOGIN' }))

      const res = await verifyCodeRoute(
        verifyReq({ purpose: 'LOGIN', code: otherThan(sentCode()), remember: true })
      )
      expect(res.status).toBe(400)
      expect(deviceCookieOf(res)).toBeNull()
      expect(await db.trustedDevice.count({ where: { userId: user.id } })).toBe(0)
    })
  })

  // All five reasons the store can return must reach the member, each as its
  // own sentence, so that a member is never told only "that did not work".
  describe('explains every failure reason with its own sentence', () => {
    async function failure(setup: (userId: string) => Promise<string>) {
      const user = await makeUser()
      getServerSession.mockResolvedValue({ user: { id: user.id } })
      const code = await setup(user.id)
      const res = await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code }))
      return { status: res.status, body: (await res.json()) as { reason: string; error: string } }
    }

    const setups: Record<string, (userId: string) => Promise<string>> = {
      no_code: async () => '123456',
      superseded: async () => {
        await requestCode(post({ purpose: 'LOGIN' }))
        const first = sentCode()
        await requestCode(post({ purpose: 'LOGIN' }))
        return first
      },
      expired: async (userId) => {
        await requestCode(post({ purpose: 'LOGIN' }))
        await db.authCode.updateMany({
          where: { userId, consumedAt: null },
          data: { expiresAt: new Date(Date.now() - 1000) },
        })
        return sentCode()
      },
      locked_out: async (userId) => {
        await requestCode(post({ purpose: 'LOGIN' }))
        await db.authCode.updateMany({ where: { userId, consumedAt: null }, data: { attempts: 5 } })
        return sentCode()
      },
      mismatch: async () => {
        await requestCode(post({ purpose: 'LOGIN' }))
        return otherThan(sentCode())
      },
    }

    const expectedSentence: Record<string, RegExp> = {
      no_code: /no code waiting/i,
      superseded: /replaced by a newer one/i,
      expired: /has expired/i,
      locked_out: /too many attempts on that code/i,
      mismatch: /did not match/i,
    }

    it('gives each reason an actionable sentence, and no two the same', async () => {
      const sentences = new Set<string>()
      for (const reason of Object.keys(setups)) {
        const { status, body } = await failure(setups[reason])
        expect(status).toBe(400)
        expect(body.reason).toBe(reason)
        expect(body.error).toMatch(expectedSentence[reason])
        sentences.add(body.error)
      }
      expect(sentences.size).toBe(5)
    })
  })
})

describe('POST /api/auth/device/check', () => {
  it('exports POST and nothing that answers a GET', () => {
    // The device cookie is SameSite=Lax, which is sent on top-level cross-site
    // GET navigation. A GET that grants trust and rotates the token would let
    // another site cause that. This route mutates, so it is a POST only.
    expect(typeof deviceCheckModule.POST).toBe('function')
    expect((deviceCheckModule as Record<string, unknown>).GET).toBeUndefined()
  })

  it('refuses an unauthenticated caller', async () => {
    getServerSession.mockResolvedValue(null)
    expect((await deviceCheck()).status).toBe(401)
  })

  it('is not trusted when the browser sends no cookie', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    const res = await deviceCheck()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ trusted: false })
    expect(deviceCookieOf(res)).toBeNull()
  })

  it('is not trusted when the cookie is unknown, and stamps nothing', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    cookieJar[TRUSTED_DEVICE_COOKIE] = 'f'.repeat(64)
    const res = await deviceCheck()
    expect(await res.json()).toEqual({ trusted: false })
    const after = await db.user.findUnique({ where: { id: user.id }, select: { loginVerifiedAt: true } })
    expect(after!.loginVerifiedAt).toBeNull()
  })

  it('trusts the remembered browser, stamps the login factor only, and rotates the cookie', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    await requestCode(post({ purpose: 'LOGIN' }))
    const minted = deviceCookieOf(
      await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: sentCode(), remember: true }))
    )!
    // A later login: clear the factor, then present the cookie. Once only --
    // rotation is a conditional claim, so a second presentation of the same
    // token is not expected to succeed.
    await db.user.update({ where: { id: user.id }, data: { loginVerifiedAt: null } })
    cookieJar[TRUSTED_DEVICE_COOKIE] = minted

    const res = await deviceCheck()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ trusted: true })

    const rotated = deviceCookieOf(res)
    expect(rotated).toMatch(/^[0-9a-f]{64}$/)
    expect(rotated).not.toBe(minted)

    const after = await db.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(after!.loginVerifiedAt).not.toBeNull()
    // A trusted device never satisfies the step-up.
    expect(after!.stepUpVerifiedAt).toBeNull()
  })

  it('does not honour another members cookie', async () => {
    const owner = await makeUser()
    const other = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: owner.id } })
    await requestCode(post({ purpose: 'LOGIN' }))
    const minted = deviceCookieOf(
      await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: sentCode(), remember: true }))
    )!

    getServerSession.mockResolvedValue({ user: { id: other.id } })
    cookieJar[TRUSTED_DEVICE_COOKIE] = minted
    const res = await deviceCheck()
    expect(await res.json()).toEqual({ trusted: false })
  })
})
