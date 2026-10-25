/**
 * @jest-environment node
 */

import { prisma } from '@/lib/prisma'
import { requiresReentry, LOCKED_STATUSES, REENTRY_WINDOW_MS } from '@/lib/reentry'
import { CLOSED_STATUSES } from '@/lib/closed-conversation'
import { checkTrustedDevice, mintTrustedDevice } from '@/lib/trusted-device'
import { suspendConversations, reopenAfterStepUp, lockConversationForSafety } from '@/lib/panic'
import { stepUpUrl, resumeUnlockPath } from '@/lib/step-up-url'
import { decodeNext } from '@/lib/callback-url'
import { deleteAccount } from '@/lib/account-deletion'

async function makeUser() {
  return prisma.user.create({
    data: {
      email: `parity-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
      password: 'x',
      firstName: 'Fixture',
      lastName: 'Person',
      role: 'MEMBER',
      isActive: true,
    },
    select: { id: true },
  })
}

// The two lists are the same notion of "closed" seen from either side: the
// gate that refuses, and the key that reopens. If they drift, a member can be
// refused on a thread the resume route will never reopen.
describe('closed means the same thing on both sides', () => {
  it('pins LOCKED_STATUSES to CLOSED_STATUSES', () => {
    // Two empty arrays would be equal, and would gate and reopen nothing.
    expect(LOCKED_STATUSES.length).toBeGreaterThan(0)
    expect(CLOSED_STATUSES.length).toBeGreaterThan(0)
    expect([...LOCKED_STATUSES].sort()).toEqual([...CLOSED_STATUSES].sort())
  })
})

describe('a trusted device does not reopen counseling', () => {
  it('leaves requiresReentry true after a device satisfies the login factor', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    const { trusted } = await checkTrustedDevice(user.id, token)
    expect(trusted).toBe(true)

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    // The login factor is satisfied...
    expect(row!.loginVerifiedAt).toBeInstanceOf(Date)
    // ...and the gate on a conversation she fled is not.
    expect(row!.stepUpVerifiedAt).toBeNull()
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, row!.stepUpVerifiedAt?.getTime() ?? null)).toBe(true)
    // The same holds for a thread the safety pipeline locked.
    expect(requiresReentry({ status: 'LOCKED_BY_SAFETY' }, row!.stepUpVerifiedAt?.getTime() ?? null)).toBe(true)
  })
})

describe('requiresReentry still reads only the step-up stamp', () => {
  const NOW = 1_700_000_000_000

  it('is false inside the window', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW - 1000, NOW)).toBe(false)
  })

  it('is true once the stamp ages out', () => {
    expect(
      requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW - REENTRY_WINDOW_MS - 1, NOW)
    ).toBe(true)
  })
})

// A panic must cost the member her place on screen, not her session. The
// disclosure promises exactly that, so the panic clears the one stamp that
// gates counseling and leaves the one that gates the dashboard alone.
describe('the panic control', () => {
  it('clears the step-up stamp and leaves the login stamp alone', async () => {
    const user = await makeUser()
    const stamp = new Date()
    await prisma.user.update({
      where: { id: user.id },
      data: { loginVerifiedAt: stamp, stepUpVerifiedAt: stamp },
    })
    await prisma.aiConversation.create({ data: { userId: user.id } })

    expect(await suspendConversations(user.id, undefined)).toBe(1)

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(row!.stepUpVerifiedAt).toBeNull()
    expect(row!.loginVerifiedAt?.getTime()).toBe(stamp.getTime())
  })
})

// A safety lock is a decision the system made after the last code, and it
// must ask for a code of its own. Otherwise a code entered a minute before the
// message that tripped the pipeline lifts the lock the moment anyone asks.
describe('a safety lock after a recent code', () => {
  it('clears the step-up stamp and leaves the login stamp alone', async () => {
    const user = await makeUser()
    const stamp = new Date()
    await prisma.user.update({
      where: { id: user.id },
      data: { loginVerifiedAt: stamp, stepUpVerifiedAt: stamp },
    })
    const thread = await prisma.aiConversation.create({ data: { userId: user.id }, select: { id: true } })

    await lockConversationForSafety(user.id, thread.id)

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(row!.stepUpVerifiedAt).toBeNull()
    expect(row!.loginVerifiedAt?.getTime()).toBe(stamp.getTime())
  })

  it('still demands a new code: reopenAfterStepUp refuses and the thread stays locked', async () => {
    const user = await makeUser()
    // The code was entered two minutes ago and is well inside the window.
    await prisma.user.update({
      where: { id: user.id },
      data: { stepUpVerifiedAt: new Date(Date.now() - 2 * 60 * 1000) },
    })
    const thread = await prisma.aiConversation.create({ data: { userId: user.id }, select: { id: true } })

    await lockConversationForSafety(user.id, thread.id)

    expect(await reopenAfterStepUp(user.id)).toBeNull()
    const row = await prisma.aiConversation.findUnique({ where: { id: thread.id }, select: { status: true } })
    expect(row!.status).toBe('LOCKED_BY_SAFETY')
  })

  it('does nothing to the stamp when no thread was named', async () => {
    const user = await makeUser()
    await prisma.user.update({ where: { id: user.id }, data: { stepUpVerifiedAt: new Date() } })
    await lockConversationForSafety(user.id, undefined)
    const row = await prisma.user.findUnique({ where: { id: user.id }, select: { stepUpVerifiedAt: true } })
    expect(row!.stepUpVerifiedAt).not.toBeNull()
  })
})

// The unlock is server-authoritative: the page that a step-up returns to asks
// the server to reopen, and the server checks the stamp itself.
describe('reopenAfterStepUp', () => {
  async function lockedThreadFor(userId: string) {
    return prisma.aiConversation.create({
      data: { userId, status: 'LOCKED_BY_SAFETY', suspendedAt: new Date() },
      select: { id: true },
    })
  }
  async function statusOf(id: string) {
    return (await prisma.aiConversation.findUnique({ where: { id }, select: { status: true } }))!.status
  }
  async function stamp(userId: string, stepUpVerifiedAt: Date | null) {
    await prisma.user.update({ where: { id: userId }, data: { stepUpVerifiedAt } })
  }

  it('reopens closed threads when the step-up stamp is fresh', async () => {
    const user = await makeUser()
    const thread = await lockedThreadFor(user.id)
    await stamp(user.id, new Date())
    expect(await reopenAfterStepUp(user.id)).toBe(1)
    expect(await statusOf(thread.id)).toBe('ACTIVE')
  })

  // One code, one reopening: the stamp is spent as it is used.
  it('spends the stamp, so a second call finds nothing to use', async () => {
    const user = await makeUser()
    const first = await lockedThreadFor(user.id)
    await stamp(user.id, new Date())

    expect(await reopenAfterStepUp(user.id)).toBe(1)
    const row = await prisma.user.findUnique({ where: { id: user.id }, select: { stepUpVerifiedAt: true } })
    expect(row!.stepUpVerifiedAt).toBeNull()

    // Locked again afterwards, by any route that does not clear the stamp.
    await prisma.aiConversation.update({ where: { id: first.id }, data: { status: 'LOCKED_BY_SAFETY' } })
    expect(await reopenAfterStepUp(user.id)).toBeNull()
    expect(await statusOf(first.id)).toBe('LOCKED_BY_SAFETY')
  })

  it('lets only one of two racing requests spend the same code', async () => {
    const user = await makeUser()
    await lockedThreadFor(user.id)
    await stamp(user.id, new Date())
    const results = await Promise.all([reopenAfterStepUp(user.id), reopenAfterStepUp(user.id)])
    expect(results.filter((r) => r !== null)).toHaveLength(1)
  })

  it('refuses, and leaves the thread closed, when there is no step-up stamp', async () => {
    const user = await makeUser()
    const thread = await lockedThreadFor(user.id)
    expect(await reopenAfterStepUp(user.id)).toBeNull()
    expect(await statusOf(thread.id)).toBe('LOCKED_BY_SAFETY')
  })

  it('refuses once the stamp has aged out of the window', async () => {
    const user = await makeUser()
    const thread = await lockedThreadFor(user.id)
    await stamp(user.id, new Date(Date.now() - REENTRY_WINDOW_MS - 60_000))
    expect(await reopenAfterStepUp(user.id)).toBeNull()
    expect(await statusOf(thread.id)).toBe('LOCKED_BY_SAFETY')
  })

  it('is not satisfied by a trusted device, which only sets the login stamp', async () => {
    const user = await makeUser()
    const thread = await lockedThreadFor(user.id)
    const token = await mintTrustedDevice(user.id, null)
    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(true)
    expect(await reopenAfterStepUp(user.id)).toBeNull()
    expect(await statusOf(thread.id)).toBe('LOCKED_BY_SAFETY')
  })

  it('leaves other members threads closed', async () => {
    const mine = await makeUser()
    const theirs = await makeUser()
    const theirThread = await lockedThreadFor(theirs.id)
    await stamp(mine.id, new Date())
    await reopenAfterStepUp(mine.id)
    expect(await statusOf(theirThread.id)).toBe('LOCKED_BY_SAFETY')
  })
})

// Callers must send a member to the step-up gate with an opaque marker, never
// a readable path, and the marker must come back as the same path.
describe('the step-up gate URL', () => {
  it('selects step-up mode and carries an opaque next token', () => {
    const url = new URL(stepUpUrl('/chatrestore/chat'), 'http://localhost')
    expect(url.pathname).toBe('/auth/verify')
    expect(url.searchParams.get('purpose')).toBe('step-up')
    const next = url.searchParams.get('next')!
    expect(next).not.toContain('chatrestore')
    expect(decodeNext(next, '/fallback')).toBe('/chatrestore/chat')
  })

  it('keeps a query string on the return path intact', () => {
    const back = resumeUnlockPath('/chatrestore/chat')
    const url = new URL(stepUpUrl(back), 'http://localhost')
    expect(decodeNext(url.searchParams.get('next'), '/fallback')).toBe(back)
  })

  it('never carries an off-origin target', () => {
    const url = new URL(stepUpUrl('//evil.example/x'), 'http://localhost')
    expect(url.searchParams.get('purpose')).toBe('step-up')
    expect(url.searchParams.get('next')).toBeNull()
  })
})

// Nothing that could sign a person in may outlive the account: not a browser
// she asked us to remember, not a code still waiting to be typed, and not
// either verification clock.
describe('deleting an account', () => {
  it('removes trusted devices and pending codes and clears both stamps', async () => {
    const user = await makeUser()
    const now = new Date()
    await prisma.user.update({
      where: { id: user.id },
      data: { loginVerifiedAt: now, stepUpVerifiedAt: now },
    })
    expect(await mintTrustedDevice(user.id, 'Chrome on Windows')).not.toBeNull()
    await prisma.authCode.create({
      data: {
        userId: user.id,
        purpose: 'STEP_UP',
        codeHash: 'x',
        channels: 'email',
        expiresAt: new Date(now.getTime() + 5 * 60 * 1000),
      },
    })
    expect(await prisma.trustedDevice.count({ where: { userId: user.id } })).toBe(1)
    expect(await prisma.authCode.count({ where: { userId: user.id } })).toBe(1)

    await deleteAccount(user.id)

    expect(await prisma.trustedDevice.count({ where: { userId: user.id } })).toBe(0)
    expect(await prisma.authCode.count({ where: { userId: user.id } })).toBe(0)
    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeNull()
    expect(row!.stepUpVerifiedAt).toBeNull()
  })
})
