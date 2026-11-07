/**
 * @jest-environment node
 */
jest.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: jest.fn() } } }))

import { prisma } from '@/lib/prisma'
import { isAdminRole, userFromSession } from '@/lib/security/session-user'

/**
 * Rule 2 of the audit: never trust a role the browser carries. The session
 * JWT's role is frozen at sign-in for up to twelve hours, so privilege is read
 * from the user row instead -- and a suspended, banned, deactivated or deleted
 * account gets nothing, whatever its token still says.
 */
const findUnique = prisma.user.findUnique as jest.Mock

const ACTIVE = { id: 'u1', role: 'ADMIN', email: 'a@example.invalid', isActive: true, status: 'ACTIVE', deletedAt: null }

beforeEach(() => findUnique.mockReset())

describe('userFromSession', () => {
  it('returns the role from the database, not the token', async () => {
    findUnique.mockResolvedValue({ ...ACTIVE, role: 'MEMBER' })
    const user = await userFromSession({ user: { id: 'u1', role: 'SUPER_ADMIN' } } as never)
    expect(user).toEqual({ id: 'u1', role: 'MEMBER', email: 'a@example.invalid' })
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u1' } }))
  })

  it('falls back to the email when the token carries no id', async () => {
    findUnique.mockResolvedValue(ACTIVE)
    await userFromSession({ user: { email: 'a@example.invalid' } } as never)
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'a@example.invalid' } }))
  })

  it.each([
    ['suspended', { status: 'SUSPENDED' }],
    ['banned', { status: 'BANNED' }],
    ['deactivated', { isActive: false }],
    ['deleted', { deletedAt: new Date() }],
  ])('refuses a %s account', async (_label, override) => {
    findUnique.mockResolvedValue({ ...ACTIVE, ...override })
    expect(await userFromSession({ user: { id: 'u1' } } as never)).toBeNull()
  })

  it('refuses no session, and a row that is gone', async () => {
    expect(await userFromSession(null)).toBeNull()
    expect(findUnique).not.toHaveBeenCalled()
    findUnique.mockResolvedValue(null)
    expect(await userFromSession({ user: { id: 'gone' } } as never)).toBeNull()
  })
})

describe('isAdminRole', () => {
  it('is true only for the two admin roles', () => {
    expect(isAdminRole('ADMIN' as never)).toBe(true)
    expect(isAdminRole('SUPER_ADMIN' as never)).toBe(true)
    expect(isAdminRole('STAFF' as never)).toBe(false)
    expect(isAdminRole(null)).toBe(false)
  })
})
