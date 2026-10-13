/**
 * Group oversight's in-dashboard destinations.
 *
 * The table used to live at /oversight/groups, outside every dashboard,
 * because four roles share it. The cost landed on the person using it: a coach
 * followed a sidebar link and watched her sidebar disappear, which reads as a
 * broken page.
 *
 * What these tests hold is the bit that can silently rot: every eligible role
 * must have somewhere to land, and nobody else may be sent anywhere.
 */
import fs from 'fs'
import path from 'path'
import {
  OVERSIGHT_DASHBOARD_HREF,
  OVERSIGHT_ROUTE_ROLES as OVERSIGHT_ROLES,
  oversightHrefFor,
} from '@/lib/groups/oversight-routes'

/**
 * The eligible-role list is duplicated in the pure routes module so that this
 * test can import it without dragging next-auth and Prisma in. This asserts
 * the duplicate has not drifted from the authority in oversight.ts.
 */
function accessModuleRoles(): string[] {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'src/lib/groups/oversight.ts'),
    'utf8'
  )
  const match = source.match(/OVERSIGHT_ROLES = \[([^\]]+)\]/)
  if (!match) throw new Error('OVERSIGHT_ROLES not found in oversight.ts')
  return match[1]
    .split(',')
    .map((part) => part.trim().replace(/^'|'$/g, ''))
    .filter(Boolean)
}

/** Local stand-in: the routes module is the thing under test. */
function isOversightRole(role: string): boolean {
  return (OVERSIGHT_ROLES as readonly string[]).includes(role)
}

describe('the duplicated role list', () => {
  it('matches the authority in oversight.ts', () => {
    expect([...OVERSIGHT_ROLES].sort()).toEqual(accessModuleRoles().sort())
  })
})

describe('OVERSIGHT_DASHBOARD_HREF', () => {
  it('covers every oversight role, with nothing left over', () => {
    expect(Object.keys(OVERSIGHT_DASHBOARD_HREF).sort()).toEqual([...OVERSIGHT_ROLES].sort())
  })

  it('sends every role somewhere inside a dashboard', () => {
    for (const role of OVERSIGHT_ROLES) {
      const href = OVERSIGHT_DASHBOARD_HREF[role]
      expect(href).toMatch(/^\/(coach\/provider-dashboard|ambassador\/dashboard|admin)\//)
    }
  })

  it('sends nobody back to the standalone page it replaced', () => {
    // A redirect loop is the one failure that makes this worse than before.
    for (const role of OVERSIGHT_ROLES) {
      expect(OVERSIGHT_DASHBOARD_HREF[role]).not.toBe('/oversight/groups')
    }
  })

  it('puts coaches and ambassadors in their own portals, not the admin one', () => {
    expect(OVERSIGHT_DASHBOARD_HREF.COACH).toContain('/coach/provider-dashboard')
    expect(OVERSIGHT_DASHBOARD_HREF.VOLUNTEER).toContain('/ambassador/dashboard')
  })

  it('sends both admin roles to the same admin page', () => {
    expect(OVERSIGHT_DASHBOARD_HREF.ADMIN).toBe(OVERSIGHT_DASHBOARD_HREF.SUPER_ADMIN)
    expect(OVERSIGHT_DASHBOARD_HREF.ADMIN).toContain('/admin/')
  })
})

describe('oversightHrefFor', () => {
  it.each([...OVERSIGHT_ROLES])('resolves %s', (role) => {
    expect(oversightHrefFor(role)).toBe(OVERSIGHT_DASHBOARD_HREF[role])
  })

  it('refuses a role that is not eligible', () => {
    // MEMBER and STAFF are not oversight roles, and must not be redirected
    // into a dashboard they cannot see -- a redirect that reveals which
    // dashboard you were sorted into is a disclosure of its own.
    expect(oversightHrefFor('MEMBER')).toBeNull()
    expect(oversightHrefFor('STAFF')).toBeNull()
    expect(oversightHrefFor('GUEST')).toBeNull()
  })

  it('refuses nothing at all', () => {
    expect(oversightHrefFor(null)).toBeNull()
    expect(oversightHrefFor(undefined)).toBeNull()
    expect(oversightHrefFor('')).toBeNull()
  })

  it('agrees with isOversightRole', () => {
    for (const role of ['COACH', 'VOLUNTEER', 'ADMIN', 'SUPER_ADMIN', 'MEMBER', 'STAFF', 'GUEST']) {
      expect(oversightHrefFor(role) !== null).toBe(isOversightRole(role))
    }
  })
})
