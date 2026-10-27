/**
 * The /admin layout chooses a shell for whoever is looking.
 *
 * One URL, two kinds of chrome: an administrator gets the admin sidebar, and a
 * staff member or ambassador who was granted a page gets that page inside their
 * own portal. These drive the real async layout and render what it returns, with
 * only the viewer and the stored grants stubbed, so the whole choice -- role,
 * grant filter, shell -- is under test rather than any one piece of it.
 */
jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/events',
  useRouter: () => ({ push: jest.fn() }),
  redirect: jest.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  }),
}))
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { name: 'Grace Hope' } } }),
  signOut: jest.fn(),
}))
// The real provider opens a session fetch; the layout's choice is what is tested.
jest.mock('@/components/auth-provider', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
jest.mock('@/components/ui/toaster', () => ({ Toaster: () => null }))
jest.mock('@/components/notifications/NotificationBell', () => ({
  NotificationBell: () => null,
}))
jest.mock('@/components/layout/RoleSwitcher', () => ({ RoleSwitcher: () => null }))
jest.mock('@/lib/session', () => ({ requireUser: jest.fn() }))
jest.mock('@/lib/admin-pages/grants', () => ({ grantedPageKeys: jest.fn() }))

import { render, screen, within } from '@testing-library/react'
import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { grantedPageKeys } from '@/lib/admin-pages/grants'
import AdminLayout from '@/app/admin/layout'
import { AdminShell } from '@/components/layout/AdminShell'

async function renderLayout(role: string, held: string[] = [], status = 'ACTIVE') {
  ;(requireUser as jest.Mock).mockResolvedValue({ id: 'u1', role, status })
  ;(grantedPageKeys as jest.Mock).mockResolvedValue(held)
  render(await AdminLayout({ children: <p>page body</p> }))
}

const adminHrefs = () =>
  screen
    .queryAllByRole('link')
    .map((a) => a.getAttribute('href') ?? '')
    .filter((h) => h.startsWith('/admin'))

beforeEach(() => jest.clearAllMocks())

describe('AdminShell', () => {
  it('is the admin sidebar with the page inside it', () => {
    render(
      <AdminShell>
        <p>page body</p>
      </AdminShell>
    )
    expect(screen.getByText('page body')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Admin Panel/ })).toHaveAttribute('href', '/admin')
  })
})

describe.each(['ADMIN', 'SUPER_ADMIN'])('the admin layout for %s', (role) => {
  it('gives the admin sidebar with the full navigation', async () => {
    await renderLayout(role)
    const sidebar = within(screen.getByRole('complementary'))
    expect(sidebar.getByRole('link', { name: /Admin Panel/ })).toBeInTheDocument()
    expect(sidebar.getByRole('link', { name: 'Audit Log' })).toHaveAttribute('href', '/admin/audit-log')
    expect(sidebar.getByRole('link', { name: 'Payroll' })).toHaveAttribute('href', '/admin/payroll')
    expect(screen.getByText('page body')).toBeInTheDocument()
  })

  it('does not look up grants, because the role already holds every page', async () => {
    await renderLayout(role)
    expect(grantedPageKeys).not.toHaveBeenCalled()
  })
})

describe('the admin layout for a granted staff member', () => {
  it('gives their own portal chrome, not the admin sidebar', async () => {
    await renderLayout('STAFF', ['events'])
    // The shell repeats its logo in a mobile header; the sidebar is the one place
    // that names the portal once.
    const sidebar = within(screen.getByRole('complementary'))
    expect(sidebar.getByRole('link', { name: /Staff\s+Portal/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Admin Panel/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Audit Log' })).not.toBeInTheDocument()
    expect(screen.getByText('page body')).toBeInTheDocument()
  })

  it('shows only the pages they hold', async () => {
    await renderLayout('STAFF', ['events', 'beneficiaries'])
    expect(adminHrefs().sort()).toEqual(['/admin/beneficiaries', '/admin/events'])
  })

  it('leaves out a held page that is registered but not wired', async () => {
    await renderLayout('STAFF', ['events', 'media'])
    expect(adminHrefs()).toEqual(['/admin/events'])
  })

  it('shows no admin link at all when nothing is granted', async () => {
    await renderLayout('STAFF', [])
    expect(adminHrefs()).toEqual([])
  })

  // The grant rows outlive the account's standing, and a row that leads to
  // /unauthorized is the padlock this work exists to remove.
  it.each(['SUSPENDED', 'BANNED', 'DELETED'])(
    'shows no admin link to an account that is %s, whatever it holds',
    async (status) => {
      await renderLayout('STAFF', ['events', 'beneficiaries'], status)
      expect(adminHrefs()).toEqual([])
    }
  )

  it('leaves out a held page whose guard does not enforce a grant yet', async () => {
    await renderLayout('STAFF', ['events', 'chatrestore-cases'])
    expect(adminHrefs()).toEqual(['/admin/events'])
  })
})

describe('the admin layout for a granted ambassador', () => {
  it('gives the ambassador portal chrome with only their pages', async () => {
    await renderLayout('VOLUNTEER', ['events'])
    const sidebar = within(screen.getByRole('complementary'))
    expect(sidebar.getByRole('link', { name: /Ambassador\s+Portal/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Admin Panel/ })).not.toBeInTheDocument()
    expect(adminHrefs()).toEqual(['/admin/events'])
  })

  it('leaves out a held page that is not offered to ambassadors', async () => {
    await renderLayout('VOLUNTEER', ['events', 'payroll', 'beneficiaries'])
    expect(adminHrefs()).toEqual(['/admin/events'])
  })

  it('shows no admin link to a suspended ambassador', async () => {
    await renderLayout('VOLUNTEER', ['events'], 'SUSPENDED')
    expect(adminHrefs()).toEqual([])
  })
})

describe('the admin layout for a role with no shell', () => {
  it.each(['COACH', 'MEMBER', 'SOMETHING_NEW'])(
    'sends %s to /unauthorized rather than drawing any chrome',
    async (role) => {
      ;(requireUser as jest.Mock).mockResolvedValue({ id: 'u1', role })
      await expect(AdminLayout({ children: <p>page body</p> })).rejects.toThrow(
        'NEXT_REDIRECT /unauthorized'
      )
      expect(redirect).toHaveBeenCalledWith('/unauthorized')
      expect(grantedPageKeys).not.toHaveBeenCalled()
    }
  )
})
