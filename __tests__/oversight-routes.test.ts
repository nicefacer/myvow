// oversight.ts reads the session and database; only its role list is needed here.
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({ prisma: {} }))

import { oversightPathFor, OVERSIGHT_PATHS } from '@/lib/groups/oversight-routes'
import { OVERSIGHT_ROLES } from '@/lib/groups/oversight'

describe('oversightPathFor (Slice 25a)', () => {
  it('routes each eligible role into its own dashboard', () => {
    expect(oversightPathFor('COACH')).toBe('/coach/provider-dashboard/group-oversight')
    expect(oversightPathFor('VOLUNTEER')).toBe('/ambassador/dashboard/group-oversight')
    expect(oversightPathFor('ADMIN')).toBe('/admin/group-oversight')
    expect(oversightPathFor('SUPER_ADMIN')).toBe('/admin/group-oversight')
  })

  it('keeps every path inside a dashboard tree, never the legacy standalone page', () => {
    for (const path of Object.values(OVERSIGHT_PATHS)) {
      expect(path).not.toMatch(/^\/oversight\//)
      expect(path).toMatch(/^\/(coach\/provider-dashboard|ambassador\/dashboard|admin)\//)
    }
  })

  it('fails closed for roles without oversight access', () => {
    for (const role of ['MEMBER', 'GUEST', 'STAFF', '', null, undefined, 'admin']) {
      expect(oversightPathFor(role as string | null | undefined)).toBeNull()
    }
  })

  it('covers exactly the roles requireOversightUser admits', () => {
    for (const role of OVERSIGHT_ROLES) expect(oversightPathFor(role)).not.toBeNull()
    expect(Object.keys(OVERSIGHT_PATHS).sort()).toEqual([...OVERSIGHT_ROLES].sort())
  })
})
