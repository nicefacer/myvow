/**
 * @jest-environment node
 */

import { prisma } from '@/lib/prisma'
import { issueCode, verifyCode } from '@/lib/auth-code-store'
import { hashCode, MAX_ATTEMPTS, CODE_TTL_MS } from '@/lib/auth-code'

async function makeUser(overrides: Record<string, unknown> = {}) {
  return prisma.user.create({
    data: {
      email: `code-store-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
      password: 'x',
      firstName: 'Fixture',
      lastName: 'Person',
      role: 'MEMBER',
      isActive: true,
      ...overrides,
    },
    select: { id: true },
  })
}

describe('issueCode', () => {
  it('writes a hashed row and returns the plaintext once', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    expect(issued).not.toBeNull()
    expect(issued!.code).toMatch(/^[0-9]{6}$/)

    const rows = await prisma.authCode.findMany({ where: { userId: user.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0].codeHash).toBe(hashCode(issued!.code))
    // The plaintext is nowhere in the row.
    expect(JSON.stringify(rows[0])).not.toContain(issued!.code)
  })

  it('records the channels it went out on', async () => {
    const user = await makeUser()
    await issueCode(user.id, 'LOGIN', ['email', 'sms'])
    const row = await prisma.authCode.findFirst({ where: { userId: user.id } })
    expect(row!.channels).toBe('email,sms')
  })

  // Review Focus 5: a deactivated account is not issued a code at all.
  it('refuses an inactive account', async () => {
    const user = await makeUser({ isActive: false })
    expect(await issueCode(user.id, 'LOGIN', ['email'])).toBeNull()
    expect(await prisma.authCode.count({ where: { userId: user.id } })).toBe(0)
  })

  it('refuses an account that does not exist', async () => {
    expect(await issueCode('nope-not-a-cuid', 'LOGIN', ['email'])).toBeNull()
  })

  // Review Focus 3: only one code of a purpose is ever live.
  it('supersedes an earlier unconsumed code of the same purpose', async () => {
    const user = await makeUser()
    const first = await issueCode(user.id, 'LOGIN', ['email'])
    const second = await issueCode(user.id, 'LOGIN', ['email'])

    expect(await verifyCode(user.id, 'LOGIN', first!.code)).toEqual({
      ok: false,
      reason: 'superseded',
    })
    expect(await verifyCode(user.id, 'LOGIN', second!.code)).toEqual({ ok: true })
  })

  it('does not supersede a code of the other purpose', async () => {
    const user = await makeUser()
    const stepUp = await issueCode(user.id, 'STEP_UP', ['email'])
    await issueCode(user.id, 'LOGIN', ['email'])
    expect(await verifyCode(user.id, 'STEP_UP', stepUp!.code)).toEqual({ ok: true })
  })
})

describe('verifyCode', () => {
  it('stamps loginVerifiedAt for a LOGIN code and leaves stepUpVerifiedAt alone', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({ ok: true })

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeInstanceOf(Date)
    expect(row!.stepUpVerifiedAt).toBeNull()
  })

  it('stamps both for a STEP_UP code, because reopening implies being signed in', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'STEP_UP', ['email'])
    expect(await verifyCode(user.id, 'STEP_UP', issued!.code)).toEqual({ ok: true })

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(row!.stepUpVerifiedAt).toBeInstanceOf(Date)
    expect(row!.loginVerifiedAt).toBeInstanceOf(Date)
  })

  it('accepts a formatted paste', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const spaced = `${issued!.code.slice(0, 3)} ${issued!.code.slice(3)}`
    expect(await verifyCode(user.id, 'LOGIN', spaced)).toEqual({ ok: true })
  })

  it('consumes the code, so it cannot be replayed', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({ ok: true })
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })

  it('refuses when no code was ever issued', async () => {
    const user = await makeUser()
    expect(await verifyCode(user.id, 'LOGIN', '123456')).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })

  it('refuses an expired code and says so', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const later = new Date(Date.now() + CODE_TTL_MS + 1000)
    expect(await verifyCode(user.id, 'LOGIN', issued!.code, later)).toEqual({
      ok: false,
      reason: 'expired',
    })
  })

  it('counts a wrong guess', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const wrong = issued!.code === '000000' ? '111111' : '000000'
    expect(await verifyCode(user.id, 'LOGIN', wrong)).toEqual({
      ok: false,
      reason: 'mismatch',
    })
    const row = await prisma.authCode.findFirst({ where: { userId: user.id } })
    expect(row!.attempts).toBe(1)
  })

  it('burns the code after the attempt cap, even for the right code', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const wrong = issued!.code === '000000' ? '111111' : '000000'

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await verifyCode(user.id, 'LOGIN', wrong)
    }

    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'locked_out',
    })
    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeNull()
  })

  it('refuses a LOGIN code presented as a STEP_UP', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    expect(await verifyCode(user.id, 'STEP_UP', issued!.code)).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })

  it('refuses one member a code issued to another', async () => {
    const [a, b] = [await makeUser(), await makeUser()]
    const issued = await issueCode(a.id, 'LOGIN', ['email'])
    expect(await verifyCode(b.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })

  // Review Focus 5: deactivated between issue and redemption.
  it('refuses a code issued before the account was deactivated', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    await prisma.user.update({ where: { id: user.id }, data: { isActive: false } })
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })

  it('locks out a live code already at the attempt cap', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    await prisma.authCode.updateMany({
      where: { userId: user.id },
      data: { attempts: MAX_ATTEMPTS },
    })
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'locked_out',
    })
  })

  it('does not count a replaced code against the live one', async () => {
    const user = await makeUser()
    const first = await issueCode(user.id, 'LOGIN', ['email'])
    await issueCode(user.id, 'LOGIN', ['email'])
    await verifyCode(user.id, 'LOGIN', first!.code)
    const live = await prisma.authCode.findFirst({
      where: { userId: user.id, consumedAt: null },
    })
    expect(live!.attempts).toBe(0)
  })

  it('lets only one of two simultaneous redemptions succeed', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const results = await Promise.all([
      verifyCode(user.id, 'LOGIN', issued!.code, new Date(Date.now() + 1000)),
      verifyCode(user.id, 'LOGIN', issued!.code, new Date(Date.now() + 2000)),
    ])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    // The loser is refused, never a second success.
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: 'no_code' })

    // Stamped by exactly one redemption: the consumed row and the member agree
    // on a single instant, whichever call won.
    const row = await prisma.authCode.findFirst({ where: { userId: user.id } })
    const member = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true },
    })
    expect(row!.consumedAt).not.toBeNull()
    expect(member!.loginVerifiedAt!.getTime()).toBe(row!.consumedAt!.getTime())
  })

  it('holds the attempt cap against a flood of parallel wrong guesses', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const wrong = issued!.code === '000000' ? '111111' : '000000'

    await Promise.all(Array.from({ length: 25 }, () => verifyCode(user.id, 'LOGIN', wrong)))

    const row = await prisma.authCode.findFirst({ where: { userId: user.id } })
    expect(row!.attempts).toBe(MAX_ATTEMPTS)
    expect(row!.consumedAt).not.toBeNull()
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'locked_out',
    })
  })

  it('tells the live code from a replaced one when createdAt ties', async () => {
    const user = await makeUser()
    const first = await issueCode(user.id, 'LOGIN', ['email'])
    const second = await issueCode(user.id, 'LOGIN', ['email'])
    // Two issues in one millisecond: identical createdAt, order unspecified.
    await prisma.authCode.updateMany({
      where: { userId: user.id },
      data: { createdAt: new Date('2026-01-01T00:00:00.000Z') },
    })
    expect(await verifyCode(user.id, 'LOGIN', first!.code)).toEqual({
      ok: false,
      reason: 'superseded',
    })
    expect(await verifyCode(user.id, 'LOGIN', second!.code)).toEqual({ ok: true })
  })

  it('leaves an already-set stepUpVerifiedAt untouched on a LOGIN success', async () => {
    const stamped = new Date('2026-01-01T00:00:00.000Z')
    const user = await makeUser({ stepUpVerifiedAt: stamped })
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({ ok: true })

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { stepUpVerifiedAt: true, loginVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeInstanceOf(Date)
    expect(row!.stepUpVerifiedAt!.getTime()).toBe(stamped.getTime())
  })
})
