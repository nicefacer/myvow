/**
 * Granted admin pages in the portal sidebars.
 *
 * The registry hands icons over as lucide export NAMES because a component does
 * not survive the server-to-client boundary; these tests pin the client side of
 * that: the name becomes a real component, an empty grant list draws nothing,
 * and a granted row can never read the same as a row the portal already has.
 */
jest.mock('next/navigation', () => ({ usePathname: () => '/staff/dashboard' }))
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { name: 'Grace Hope' } } }),
  signOut: jest.fn(),
}))
jest.mock('@/components/notifications/NotificationBell', () => ({
  NotificationBell: () => null,
}))
jest.mock('@/lib/session', () => ({ requireUser: jest.fn() }))
jest.mock('@/lib/admin-pages/grants', () => ({ grantedPageKeys: jest.fn() }))

import { render, screen, within } from '@testing-library/react'
import { HeartHandshake, ShieldCheck } from 'lucide-react'
import { ADMIN_PAGE_ICONS, grantedAdminSection } from '@/components/layout/granted-admin-section'
import type { GrantedPageView } from '@/lib/admin-pages/granted-nav'
import { StaffPortalChrome } from '@/components/layout/StaffPortalChrome'
import { AmbassadorPortalChrome } from '@/components/layout/AmbassadorPortalChrome'
import { ADMIN_PAGES } from '@/lib/admin-pages/registry'
import { requireUser } from '@/lib/session'
import { grantedPageKeys } from '@/lib/admin-pages/grants'
import StaffDashboardLayout from '@/app/staff/dashboard/layout'
import AmbassadorDashboardLayout from '@/app/ambassador/dashboard/layout'

const view = (key: string): GrantedPageView => {
  const p = ADMIN_PAGES.find((x) => x.key === key)!
  return { key: p.key, href: p.href, label: p.label, icon: p.icon }
}

const EVENTS = view('events')
const BENEFICIARIES = view('beneficiaries')
const REPORTS = view('reports')

const adminLinks = () =>
  screen
    .queryAllByRole('link')
    .filter((a) => (a.getAttribute('href') ?? '').startsWith('/admin'))

// The sidebar only: the shell repeats its logo and upgrade link in the mobile
// header, and those repeats are not rows anyone could confuse with each other.
const sidebarLinkNames = () =>
  within(screen.getByRole('complementary'))
    .getAllByRole('link')
    .map((a) => a.textContent?.trim())

describe('grantedAdminSection', () => {
  it('returns null when nothing is granted', () => {
    expect(grantedAdminSection([])).toBeNull()
  })

  it('labels the section Administration', () => {
    expect(grantedAdminSection([EVENTS])!.label).toBe('Administration')
  })

  it('resolves an icon name to the lucide component', () => {
    const section = grantedAdminSection([view('chatrestore-cases')])!
    expect(section.items[0].icon).toBe(HeartHandshake)
  })

  it('shows each page under its registry label and href', () => {
    const [item] = grantedAdminSection([EVENTS])!.items
    expect(item).toMatchObject({ name: 'All Events', href: '/admin/events' })
  })

  it('keeps the order it is given, which is the registry order', () => {
    const section = grantedAdminSection([view('chatrestore-cases'), BENEFICIARIES, EVENTS])!
    expect(section.items.map((i) => i.href)).toEqual([
      '/admin/chatrestore-cases',
      '/admin/beneficiaries',
      '/admin/events',
    ])
  })

  it('falls back to a generic icon for a name it does not know', () => {
    const section = grantedAdminSection([{ ...EVENTS, icon: 'NotAnIconAnyoneShipped' }])!
    // A row must still render and still link; a missing glyph is not worth a crash.
    expect(section.items[0].icon).toBe(ShieldCheck)
  })

  it('knows every icon the registry uses, so no page falls back by accident', () => {
    const unknown = ADMIN_PAGES.map((p) => p.icon).filter((name) => !(name in ADMIN_PAGE_ICONS))
    expect(unknown).toEqual([])
  })
})

describe.each([
  ['staff', StaffPortalChrome, 'Events'],
  ['ambassador', AmbassadorPortalChrome, 'Host Events'],
] as const)('%s portal chrome', (_portal, Chrome, ownEventsRow) => {
  const renderChrome = (granted: GrantedPageView[]) =>
    render(
      <Chrome granted={granted}>
        <p>content</p>
      </Chrome>
    )

  it('shows a granted person the Administration section with their page', () => {
    renderChrome([EVENTS])
    expect(screen.getByText('Administration')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All Events' })).toHaveAttribute('href', '/admin/events')
  })

  it('draws no Administration section and no /admin link when nothing is granted', () => {
    renderChrome([])
    expect(screen.queryByText('Administration')).not.toBeInTheDocument()
    expect(adminLinks()).toEqual([])
  })

  it('links only to the pages granted, not to the rest of the admin tree', () => {
    renderChrome([BENEFICIARIES])
    expect(adminLinks().map((a) => a.getAttribute('href'))).toEqual(['/admin/beneficiaries'])
  })

  it('adds no row whose label already exists in that sidebar', () => {
    renderChrome([EVENTS])
    // The portal's own Events row survives and the granted one is distinguishable.
    expect(screen.getAllByRole('link', { name: ownEventsRow })).toHaveLength(1)
    expect(screen.getAllByRole('link', { name: 'All Events' })).toHaveLength(1)
  })

  it('has no two rows with the same label even when every page is granted', () => {
    renderChrome(ADMIN_PAGES.map((p) => view(p.key)))
    const names = sidebarLinkNames()
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
  })
})

describe('the staff sidebar', () => {
  it('keeps its own Explore rows and loses the four dead /admin links', () => {
    render(
      <StaffPortalChrome granted={[]}>
        <p>content</p>
      </StaffPortalChrome>
    )
    expect(screen.getByRole('link', { name: 'Events' })).toHaveAttribute('href', '/staff/dashboard/events')
    expect(screen.getByRole('link', { name: 'Programs' })).toHaveAttribute('href', '/staff/dashboard/programs')
    expect(adminLinks()).toEqual([])
  })

  it('places Administration after Explore', () => {
    render(
      <StaffPortalChrome granted={[REPORTS]}>
        <p>content</p>
      </StaffPortalChrome>
    )
    const headings = screen.getAllByText(/^(My Work|Explore|Administration|Community & Care)$/).map((h) => h.textContent)
    expect(headings).toEqual(['My Work', 'Explore', 'Administration', 'Community & Care'])
  })
})

describe('the ambassador sidebar', () => {
  it('places Administration after Outreach', () => {
    render(
      <AmbassadorPortalChrome granted={[BENEFICIARIES]}>
        <p>content</p>
      </AmbassadorPortalChrome>
    )
    const headings = screen.getAllByText(/^(My Space|Outreach|Administration|Help)$/).map((h) => h.textContent)
    expect(headings).toEqual(['My Space', 'Outreach', 'Administration', 'Help'])
  })
})

/**
 * Runs an async server layout and returns the props it gave the chrome. The
 * element is inspected, not rendered: what matters is what it is handed.
 */
async function chromePropsFrom(
  Layout: (p: { children: React.ReactNode }) => Promise<React.ReactElement>,
  role: string,
  held: string[],
  status = 'ACTIVE'
) {
  ;(requireUser as jest.Mock).mockResolvedValue({ id: 'u1', role, status })
  ;(grantedPageKeys as jest.Mock).mockResolvedValue(held)
  const tree = await Layout({ children: null })
  // AuthProvider > [Chrome, Toaster]
  const [chrome] = (tree.props as { children: React.ReactElement[] }).children
  return chrome.props as { granted: GrantedPageView[] }
}

describe('the server layouts', () => {
  it('hand the chrome plain strings, which survive the server-to-client boundary', async () => {
    const { granted } = await chromePropsFrom(StaffDashboardLayout, 'STAFF', ['events'])
    expect(granted).toEqual([EVENTS])
    expect(Object.values(granted[0]).every((v) => typeof v === 'string')).toBe(true)
  })

  it('list the pages in registry order, not in the order they were granted', async () => {
    const { granted } = await chromePropsFrom(StaffDashboardLayout, 'STAFF', ['reports', 'events', 'beneficiaries'])
    expect(granted.map((g) => g.key)).toEqual(['beneficiaries', 'events', 'reports'])
  })

  it('hand over nothing for a person with no grants', async () => {
    expect((await chromePropsFrom(StaffDashboardLayout, 'STAFF', [])).granted).toEqual([])
  })

  it('leave out a granted page that is not offered to the ambassador portal', async () => {
    // A grant row can outlive a registry change; the guard would refuse the page.
    const { granted } = await chromePropsFrom(AmbassadorDashboardLayout, 'VOLUNTEER', ['reports', 'events'])
    expect(granted.map((g) => g.key)).toEqual(['events'])
  })

  it('leave out a granted page whose guard does not enforce a grant yet', async () => {
    // The case queue admits every staff member by role until its gate flips, so
    // a row for it would imply a restriction the page does not make.
    const { granted } = await chromePropsFrom(StaffDashboardLayout, 'STAFF', ['chatrestore-cases', 'events'])
    expect(granted.map((g) => g.key)).toEqual(['events'])
  })

  it.each(['SUSPENDED', 'BANNED', 'DELETED'])('hand over nothing to an account that is %s', async (status) => {
    expect((await chromePropsFrom(StaffDashboardLayout, 'STAFF', ['events'], status)).granted).toEqual([])
    expect((await chromePropsFrom(AmbassadorDashboardLayout, 'VOLUNTEER', ['events'], status)).granted).toEqual([])
  })

  it('hand over nothing when the viewer carries no status, rather than assuming active', async () => {
    ;(requireUser as jest.Mock).mockResolvedValue({ id: 'u1', role: 'STAFF' })
    ;(grantedPageKeys as jest.Mock).mockResolvedValue(['events'])
    const tree = await StaffDashboardLayout({ children: null })
    const [chrome] = (tree.props as { children: React.ReactElement[] }).children
    expect((chrome.props as { granted: GrantedPageView[] }).granted).toEqual([])
  })

  it('leave out a granted page that is registered but not wired', async () => {
    const { granted } = await chromePropsFrom(StaffDashboardLayout, 'STAFF', ['media', 'events'])
    expect(granted.map((g) => g.key)).toEqual(['events'])
  })

  it('send staff and ambassadors to their own login when signed out', async () => {
    await chromePropsFrom(StaffDashboardLayout, 'STAFF', [])
    expect(requireUser).toHaveBeenLastCalledWith('/auth/s/login')
    await chromePropsFrom(AmbassadorDashboardLayout, 'VOLUNTEER', [])
    expect(requireUser).toHaveBeenLastCalledWith('/auth/a/login')
  })
})
