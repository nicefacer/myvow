/**
 * @jest-environment node
 */

import { prisma } from '@/lib/prisma'
import {
  TRUSTED_DEVICE_COOKIE,
  checkTrustedDevice,
  cookieOptions,
  deviceLabel,
  mintTrustedDevice,
  revokeTrustedDevices,
  trustEnabled,
  trustWindowMs,
} from '@/lib/trusted-device'

async function makeUser() {
  return prisma.user.create({
    data: {
      email: `device-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
      password: 'x',
      firstName: 'Fixture',
      lastName: 'Person',
      role: 'MEMBER',
      isActive: true,
    },
    select: { id: true },
  })
}

// Restore with delete when the captured value was undefined: assigning
// undefined to process.env.X stores the string "undefined" and would leak into
// other suites sharing this worker.
const ORIGINAL_DAYS = process.env.AUTH_TRUSTED_DEVICE_DAYS

function restoreDays() {
  if (ORIGINAL_DAYS === undefined) delete process.env.AUTH_TRUSTED_DEVICE_DAYS
  else process.env.AUTH_TRUSTED_DEVICE_DAYS = ORIGINAL_DAYS
}

beforeEach(() => {
  delete process.env.AUTH_TRUSTED_DEVICE_DAYS
})

afterAll(() => {
  restoreDays()
})

describe('mintTrustedDevice', () => {
  it('returns a high-entropy token and stores only its hash', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, 'Chrome on Windows')
    expect(token).toMatch(/^[0-9a-f]{64}$/)

    const row = await prisma.trustedDevice.findFirst({ where: { userId: user.id } })
    expect(row).not.toBeNull()
    expect(row!.tokenHash).not.toBe(token)
    expect(row!.label).toBe('Chrome on Windows')
    // The raw token is nowhere in the row.
    expect(JSON.stringify(row)).not.toContain(token!)
  })

  it('sets the expiry one window ahead of the moment it was minted', async () => {
    const user = await makeUser()
    const now = new Date('2026-03-01T12:00:00.000Z')
    await mintTrustedDevice(user.id, null, now)
    const row = await prisma.trustedDevice.findFirst({ where: { userId: user.id } })
    expect(row!.lastSeenAt.getTime()).toBe(now.getTime())
    expect(row!.expiresAt.getTime()).toBe(now.getTime() + trustWindowMs())
  })

  it('returns null when trust is switched off, so no row is written', async () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '0'
    const user = await makeUser()
    expect(await mintTrustedDevice(user.id, null)).toBeNull()
    expect(await prisma.trustedDevice.count({ where: { userId: user.id } })).toBe(0)
  })
})

describe('checkTrustedDevice', () => {
  it('recognises a freshly minted token and rotates it', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    const result = await checkTrustedDevice(user.id, token)

    expect(result.trusted).toBe(true)
    expect(result.rotated).toMatch(/^[0-9a-f]{64}$/)
    expect(result.rotated).not.toBe(token)
  })

  it('accepts the rotated token next time, and only that one', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    const first = await checkTrustedDevice(user.id, token)
    const second = await checkTrustedDevice(user.id, first.rotated)
    expect(second.trusted).toBe(true)
    expect(second.rotated).not.toBe(first.rotated)
  })

  it('refuses the old token once it has rotated, so a stolen cookie dies on use', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    await checkTrustedDevice(user.id, token)
    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(false)
  })

  it('lets exactly one of several simultaneous presentations of a token succeed', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    // Several rather than two: against a read-then-write rotation a pair often
    // interleaves harmlessly, and this should fail reliably if that returns.
    const results = await Promise.all(
      Array.from({ length: 6 }, () => checkTrustedDevice(user.id, token))
    )
    expect(results.filter((r) => r.trusted)).toHaveLength(1)
    // And the winner's rotated token is the one that works afterwards.
    const winner = results.find((r) => r.trusted)!
    expect((await checkTrustedDevice(user.id, winner.rotated)).trusted).toBe(true)
  })

  it('advances lastSeenAt and slides the expiry on a successful check', async () => {
    const user = await makeUser()
    const minted = new Date('2026-03-01T12:00:00.000Z')
    const token = await mintTrustedDevice(user.id, null, minted)
    const later = new Date(minted.getTime() + 5 * 24 * 60 * 60 * 1000)
    const result = await checkTrustedDevice(user.id, token, later)
    expect(result.trusted).toBe(true)

    const row = await prisma.trustedDevice.findFirst({ where: { userId: user.id } })
    expect(row!.lastSeenAt.getTime()).toBe(later.getTime())
    expect(row!.expiresAt.getTime()).toBe(later.getTime() + trustWindowMs())
  })

  // Mirrors verifyCode: a member deactivated after trusting a browser must not
  // be let through on the device path while the code path refuses her.
  it('refuses a deactivated account, and stamps nothing', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    await prisma.user.update({ where: { id: user.id }, data: { isActive: false } })

    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(false)

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeNull()
    // The claim failed as a whole, so the token was not rotated either: once
    // the account is reactivated the original cookie still works.
    await prisma.user.update({ where: { id: user.id }, data: { isActive: true } })
    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(true)
  })

  it('refuses a missing token', async () => {
    const user = await makeUser()
    expect((await checkTrustedDevice(user.id, null)).trusted).toBe(false)
    expect((await checkTrustedDevice(user.id, '')).trusted).toBe(false)
  })

  it('refuses a token that was never issued', async () => {
    const user = await makeUser()
    expect((await checkTrustedDevice(user.id, 'f'.repeat(64))).trusted).toBe(false)
  })

  // Review Focus 4: a browser trusted for A must not satisfy B.
  it('refuses one member the device trusted for another', async () => {
    const [a, b] = [await makeUser(), await makeUser()]
    const token = await mintTrustedDevice(a.id, null)
    expect((await checkTrustedDevice(b.id, token)).trusted).toBe(false)
    // And A's trust survives B's attempt -- a probe must not revoke it.
    expect((await checkTrustedDevice(a.id, token)).trusted).toBe(true)
  })

  it('does not stamp the prober when it is refused', async () => {
    const [a, b] = [await makeUser(), await makeUser()]
    const token = await mintTrustedDevice(a.id, null)
    await checkTrustedDevice(b.id, token)
    const row = await prisma.user.findUnique({
      where: { id: b.id },
      select: { loginVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeNull()
  })

  it('refuses an expired trust', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    const later = new Date(Date.now() + trustWindowMs() + 1000)
    expect((await checkTrustedDevice(user.id, token, later)).trusted).toBe(false)
  })

  it('refuses a revoked trust', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    await revokeTrustedDevices(user.id)
    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(false)
  })

  it('refuses everything when trust is switched off, even a valid row', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '0'
    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(false)
  })

  it('stamps loginVerifiedAt but never stepUpVerifiedAt', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    await checkTrustedDevice(user.id, token)

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeInstanceOf(Date)
    // The whole reason the timestamps were split: a device must not reopen
    // counseling that a panic closed.
    expect(row!.stepUpVerifiedAt).toBeNull()
  })

  it('leaves an existing stepUpVerifiedAt exactly as it was', async () => {
    const user = await makeUser()
    const earlier = new Date('2026-01-01T00:00:00.000Z')
    await prisma.user.update({ where: { id: user.id }, data: { stepUpVerifiedAt: earlier } })
    const token = await mintTrustedDevice(user.id, null)
    await checkTrustedDevice(user.id, token)

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { stepUpVerifiedAt: true },
    })
    expect(row!.stepUpVerifiedAt!.getTime()).toBe(earlier.getTime())
  })
})

describe('revokeTrustedDevices', () => {
  it('revokes every device for the member and reports how many', async () => {
    const user = await makeUser()
    await mintTrustedDevice(user.id, 'one')
    await mintTrustedDevice(user.id, 'two')
    expect(await revokeTrustedDevices(user.id)).toBe(2)
  })

  it("leaves another member's devices alone", async () => {
    const [a, b] = [await makeUser(), await makeUser()]
    const token = await mintTrustedDevice(a.id, null)
    await mintTrustedDevice(b.id, null)
    await revokeTrustedDevices(b.id)
    expect((await checkTrustedDevice(a.id, token)).trusted).toBe(true)
  })
})

describe('trustEnabled and trustWindowMs', () => {
  it('defaults to a thirty day window', () => {
    expect(trustEnabled()).toBe(true)
    expect(trustWindowMs()).toBe(30 * 24 * 60 * 60 * 1000)
  })

  it('honours the configured number of days', () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '7'
    expect(trustWindowMs()).toBe(7 * 24 * 60 * 60 * 1000)
  })

  it('treats zero as off, which restores a code on every login', () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '0'
    expect(trustEnabled()).toBe(false)
  })

  it('falls back to the default rather than trusting a malformed value forever', () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = 'not-a-number'
    expect(trustWindowMs()).toBe(30 * 24 * 60 * 60 * 1000)
  })

  // parseInt reads the leading digits and ignores the rest, so a value that
  // merely starts with a number must be rejected, not honoured. In particular
  // "0abc" must not silently switch trust off.
  it.each(['0abc', '0 days', '1e3', '7d', '-1', '3.5'])(
    'falls back to the default for the malformed value %p',
    (value) => {
      process.env.AUTH_TRUSTED_DEVICE_DAYS = value
      expect(trustEnabled()).toBe(true)
      expect(trustWindowMs()).toBe(30 * 24 * 60 * 60 * 1000)
    }
  )

  it('falls back to the default for a window so long it would overflow a date', () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '99999999999'
    expect(trustWindowMs()).toBe(30 * 24 * 60 * 60 * 1000)
    expect(Number.isNaN(new Date(Date.now() + trustWindowMs()).getTime())).toBe(false)
  })

  it('still accepts the longest permitted window', () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '3650'
    expect(trustWindowMs()).toBe(3650 * 24 * 60 * 60 * 1000)
  })
})

describe('cookie', () => {
  it('is named myvow_device', () => {
    expect(TRUSTED_DEVICE_COOKIE).toBe('myvow_device')
  })

  // A cookie that gates a login factor: dropping httpOnly would let page script
  // read it, so the whole shape is pinned rather than spot-checked.
  it('is httpOnly, lax, site-wide, with maxAge in whole seconds', () => {
    const original = process.env.NODE_ENV
    try {
      expect(cookieOptions(30 * 24 * 60 * 60 * 1000 + 999)).toEqual({
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/',
        maxAge: 30 * 24 * 60 * 60,
      })
      ;(process.env as Record<string, string | undefined>).NODE_ENV = 'production'
      expect(cookieOptions(1000).secure).toBe(true)
    } finally {
      if (original === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV
      else (process.env as Record<string, string | undefined>).NODE_ENV = original
    }
  })
})

describe('deviceLabel', () => {
  const CHROME_WIN =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

  it('summarises a browser and platform for the member to recognise', () => {
    expect(deviceLabel(CHROME_WIN)).toBe('Chrome on Windows')
  })

  // Edge and Opera user-agents also contain Chrome/ and Safari/, so the label
  // is only right if their own token is checked first. Pin that ordering.
  it('names Edge as Edge, though its user-agent also says Chrome and Safari', () => {
    expect(deviceLabel(CHROME_WIN + ' Edg/120.0.0.0')).toBe('Edge on Windows')
  })

  it('names Opera as Opera, though its user-agent also says Chrome and Safari', () => {
    expect(deviceLabel(CHROME_WIN + ' OPR/106.0.0.0')).toBe('Opera on Windows')
  })

  it('names Firefox, Safari and mobile platforms', () => {
    expect(
      deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0')
    ).toBe('Firefox on Windows')
    expect(
      deviceLabel(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15'
      )
    ).toBe('Safari on macOS')
    // An iPhone says "like Mac OS X" and an Android phone says "Linux"; the
    // more specific platform must win.
    expect(
      deviceLabel(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'
      )
    ).toBe('Safari on iOS')
    expect(
      deviceLabel(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
      )
    ).toBe('Chrome on Android')
  })

  it('returns null rather than inventing a label it cannot read', () => {
    expect(deviceLabel(null)).toBeNull()
    expect(deviceLabel('')).toBeNull()
    expect(deviceLabel('curl/8.4.0')).toBeNull()
  })
})
