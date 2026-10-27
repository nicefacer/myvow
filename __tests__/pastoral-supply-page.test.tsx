/**
 * The pastoral supply page (/admin/on-demand-pastors), and what it is allowed
 * to say.
 *
 * The schema holds no presence, availability or per-counselor capacity. The
 * page this replaced told staff pastors were "Ready for Match" and "online" on
 * the strength of an approval flag, which would have pointed a person in crisis
 * toward someone who may not have signed in for months. So the first thing
 * asserted is the absence of any such claim, outside the two passages whose job
 * is to say that the data does not exist.
 */
import { render, screen, within } from '@testing-library/react'

jest.mock('next/navigation', () => ({
  // `redirect` throws in Next; so must the mock, or a refused request would fall
  // through and query the counselors it was just refused.
  redirect: jest.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`)
  }),
  usePathname: jest.fn(() => '/admin/on-demand-pastors'),
}))
jest.mock('@/lib/session', () => ({ requireUser: jest.fn() }))
jest.mock('@/lib/prisma', () => ({
  prisma: { counselor: { findMany: jest.fn() } },
}))
// The admin shell's chrome pulls in next-auth and a role switcher; neither is
// what the navigation assertion is about.
jest.mock('@/components/layout/RoleSwitcher', () => ({ RoleSwitcher: () => null }))
jest.mock('@/components/auth-provider', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/components/ui/toaster', () => ({ Toaster: () => null }))

import React from 'react'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import OnDemandPastorsPage from '@/app/admin/on-demand-pastors/page'
import { AdminShell } from '@/components/layout/AdminShell'
import {
  PASTORAL_CASELOAD_GUIDELINE,
  PASTORAL_SUPPLY_ROLES,
  caseloadStanding,
  summarizeSupply,
} from '@/lib/pastoral-supply'

const asRequireUser = () => requireUser as unknown as jest.Mock
const findMany = () => prisma.counselor.findMany as unknown as jest.Mock

function signedInAs(role: string) {
  asRequireUser().mockResolvedValue({
    id: 'u-1',
    email: `${role.toLowerCase()}@example.invalid`,
    firstName: 'Ada',
    lastName: 'Byron',
    role,
    avatar: null,
  })
}

interface Row {
  id: string
  firstName: string
  lastName: string
  emailAddress: string
  approvedAt: Date | null
  createdAt: Date
  userId: string | null
  user: { loginVerifiedAt: Date | null } | null
  pastoralExtension: { ordinationBodyName: string } | null
  _count: { sessions: number }
}

function counselor(overrides: Partial<Row> & { active: number }): Row {
  const { active, ...rest } = overrides
  return {
    id: `c-${Math.random()}`,
    firstName: 'Pat',
    lastName: 'Pastor',
    emailAddress: 'pat@example.invalid',
    approvedAt: new Date('2026-03-01T12:00:00Z'),
    createdAt: new Date('2026-02-01T12:00:00Z'),
    userId: 'user-pat',
    user: { loginVerifiedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) },
    pastoralExtension: { ordinationBodyName: 'Assemblies of Example' },
    _count: { sessions: active },
    ...rest,
  }
}

async function renderPage() {
  return render(await OnDemandPastorsPage())
}

function rowFor(name: string): HTMLElement {
  const row = screen
    .getAllByTestId('pastoral-coach-row')
    .find((r) => r.textContent?.includes(name))
  if (!row) throw new Error(`no row for ${name}`)
  return row
}

/** The big number on a summary tile: title -> header -> card -> content. */
function tileValue(title: string): string | null {
  const card = screen.getByText(title, { selector: 'h3' }).parentElement!.parentElement!
  return card.querySelector('.text-2xl')?.textContent ?? null
}

beforeEach(() => {
  jest.clearAllMocks()
  findMany().mockResolvedValue([])
})

describe('what the page claims', () => {
  it('makes no presence, availability or readiness claim outside the disclaimers', async () => {
    signedInAs('ADMIN')
    findMany().mockResolvedValue([
      counselor({ firstName: 'Busy', active: PASTORAL_CASELOAD_GUIDELINE }),
      counselor({ firstName: 'Free', active: 0 }),
    ])
    const { container } = await renderPage()

    const full = container.textContent ?? ''
    for (const phrase of ['Ready for', 'currently available', 'Live ', 'Live Marketplace']) {
      expect(full).not.toContain(phrase)
    }

    const disclaimers = screen.getAllByTestId('presence-disclaimer')
    expect(disclaimers).toHaveLength(2)
    // The disclaimers are the one place these words may appear, because they
    // say the data does not exist.
    expect(disclaimers[0].textContent).toMatch(/does not record whether a pastor is online or available/)
    expect(disclaimers[1].textContent).toMatch(/not the pastor's stated availability/)

    const clone = container.cloneNode(true) as HTMLElement
    clone.querySelectorAll('[data-testid="presence-disclaimer"]').forEach((n) => n.remove())
    expect(clone.textContent).not.toMatch(/\b(online|live|available|availability|ready|on-demand)\b/i)
  })

  it('says plainly when nobody is approved, without implying anyone is online', async () => {
    signedInAs('ADMIN')
    await renderPage()
    expect(screen.getByText('No pastoral coaches have been approved yet.')).toBeInTheDocument()
  })

  it('has metadata that does not promise availability either', async () => {
    const { metadata } = await import('@/app/admin/on-demand-pastors/page')
    expect(metadata.title).toBe('Pastoral Coach Supply | Admin')
    expect(String(metadata.description)).toMatch(/no presence or availability/)
  })
})

describe('caseload against the guideline', () => {
  it('is a named guideline of five', () => {
    expect(PASTORAL_CASELOAD_GUIDELINE).toBe(5)
    expect(caseloadStanding(4)).toEqual({ activeSessions: 4, headroom: 1, atOrAboveGuideline: false })
    expect(caseloadStanding(5)).toEqual({ activeSessions: 5, headroom: 0, atOrAboveGuideline: true })
    // Over the guideline is not negative headroom.
    expect(caseloadStanding(7)).toEqual({ activeSessions: 7, headroom: 0, atOrAboveGuideline: true })
    expect(summarizeSupply([5, 0, 2, 7])).toEqual({
      approvedCoaches: 4,
      activeSessions: 14,
      belowGuideline: 2,
    })
  })

  it('renders a pastor at the guideline and one below it differently', async () => {
    signedInAs('ADMIN')
    findMany().mockResolvedValue([
      counselor({ firstName: 'Busy', active: 5 }),
      counselor({ firstName: 'Over', active: 7 }),
      counselor({ firstName: 'Free', active: 2 }),
    ])
    await renderPage()

    expect(within(rowFor('Busy')).getByText('At or above guideline')).toBeInTheDocument()
    expect(within(rowFor('Busy')).getByText('5 / 5')).toBeInTheDocument()
    expect(within(rowFor('Over')).getByText('At or above guideline')).toBeInTheDocument()
    expect(within(rowFor('Over')).getByText('7 / 5')).toBeInTheDocument()
    expect(within(rowFor('Free')).getByText('3 below guideline')).toBeInTheDocument()
    expect(within(rowFor('Free')).getByText('2 / 5')).toBeInTheDocument()

    // Summary tiles: 1 below the guideline, 14 active sessions, 3 coaches.
    expect(tileValue('Below Caseload Guideline')).toBe('1')
    expect(tileValue('Active Sessions')).toBe('14')
    expect(tileValue('Approved Coaches')).toBe('3')
    expect(screen.getByText('Fewer than 5 active sessions')).toBeInTheDocument()
  })

  it('takes the threshold from the named constant, not a literal in the page', async () => {
    let Page: typeof OnDemandPastorsPage | undefined
    jest.isolateModules(() => {
      jest.doMock('@/lib/pastoral-supply', () => {
        const actual = jest.requireActual('@/lib/pastoral-supply')
        return {
          ...actual,
          PASTORAL_CASELOAD_GUIDELINE: 3,
          caseloadStanding: (n: number) => ({
            activeSessions: n,
            headroom: Math.max(0, 3 - n),
            atOrAboveGuideline: n >= 3,
          }),
        }
      })
      Page = require('@/app/admin/on-demand-pastors/page').default
    })
    jest.dontMock('@/lib/pastoral-supply')

    const { requireUser: isolatedRequireUser } = jest.requireMock('@/lib/session')
    isolatedRequireUser.mockResolvedValue({ id: 'u', email: 'a@example.invalid', role: 'ADMIN' })
    const { prisma: isolatedPrisma } = jest.requireMock('@/lib/prisma')
    isolatedPrisma.counselor.findMany.mockResolvedValue([counselor({ firstName: 'Three', active: 3 })])

    render(await Page!())
    expect(within(rowFor('Three')).getByText('3 / 3')).toBeInTheDocument()
    expect(within(rowFor('Three')).getByText('At or above guideline')).toBeInTheDocument()
    expect(screen.getByText('Fewer than 3 active sessions')).toBeInTheDocument()
  })
})

describe('the recency column', () => {
  it('keeps "no login", "not recorded" and a real timestamp apart', async () => {
    signedInAs('ADMIN')
    findMany().mockResolvedValue([
      counselor({ firstName: 'Nologin', active: 0, userId: null, user: null }),
      counselor({ firstName: 'Reset', active: 0, user: { loginVerifiedAt: null } }),
      counselor({ firstName: 'Recent', active: 0 }),
    ])
    await renderPage()

    expect(within(rowFor('Nologin')).getByText('No platform login')).toBeInTheDocument()
    expect(within(rowFor('Reset')).getByText('Not recorded')).toBeInTheDocument()
    expect(within(rowFor('Recent')).getByText('3 days ago')).toBeInTheDocument()
    expect(screen.getByText('Last verified sign-in')).toBeInTheDocument()
  })
})

describe('what is read', () => {
  it('counts active sessions without loading them, and selects no member data', async () => {
    signedInAs('ADMIN')
    await renderPage()

    expect(findMany()).toHaveBeenCalledTimes(1)
    const args = findMany().mock.calls[0][0]
    expect(args.include).toBeUndefined()
    expect(args.where).toEqual({ providerType: 'PASTORAL_COACH', isApproved: true })
    expect(Object.keys(args.select).sort()).toEqual(
      [
        '_count',
        'approvedAt',
        'createdAt',
        'emailAddress',
        'firstName',
        'id',
        'lastName',
        'pastoralExtension',
        'user',
        'userId',
      ].sort()
    )
    // The sessions relation is the clinical lane; it is counted, never selected.
    expect(args.select.sessions).toBeUndefined()
    expect(args.select._count).toEqual({ select: { sessions: { where: { status: 'ACTIVE' } } } })
    // The pastor's own login contributes one timestamp -- not its email, id or subjectId.
    expect(args.select.user).toEqual({ select: { loginVerifiedAt: true } })
    expect(args.select.pastoralExtension).toEqual({ select: { ordinationBodyName: true } })

    const serialized = JSON.stringify(args)
    for (const field of ['subjectId', 'messages', 'encryptedContent', 'consent']) {
      expect(serialized).not.toContain(field)
    }
  })
})

describe('who may see it', () => {
  it('asks the admin portal for a login, the same one middleware uses for /admin', async () => {
    signedInAs('ADMIN')
    await renderPage()
    expect(asRequireUser()).toHaveBeenCalledWith('/auth/d/login')
  })

  it.each(['ADMIN', 'SUPER_ADMIN'])('renders for %s', async (role) => {
    signedInAs(role)
    await renderPage()
    expect(screen.getByRole('heading', { name: 'Pastoral Coach Supply' })).toBeInTheDocument()
  })

  it.each(['STAFF', 'COACH', 'VOLUNTEER', 'MEMBER', 'GUEST'])(
    'refuses %s before reading anything',
    async (role) => {
      signedInAs(role)
      await expect(OnDemandPastorsPage()).rejects.toThrow('NEXT_REDIRECT:/unauthorized')
      expect(redirect).toHaveBeenCalledWith('/unauthorized')
      expect(findMany()).not.toHaveBeenCalled()
    }
  )

  it('admits exactly ADMIN and SUPER_ADMIN', () => {
    expect([...PASTORAL_SUPPLY_ROLES].sort()).toEqual(['ADMIN', 'SUPER_ADMIN'])
  })
})

describe('admin navigation', () => {
  it('lists the page inside the admin panel, not as a link that leaves it', () => {
    render(
      <AdminShell>
        <div />
      </AdminShell>
    )
    const link = screen.getByRole('link', { name: 'Pastoral Coach Supply' })
    expect(link).toHaveAttribute('href', '/admin/on-demand-pastors')
    // Only the cross-tree link carries the "opens in the staff area" title.
    expect(link.getAttribute('title') ?? '').not.toMatch(/staff area/)
  })
})
