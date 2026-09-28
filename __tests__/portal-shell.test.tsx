jest.mock('next/navigation', () => ({ usePathname: () => '/client/dashboard/journal' }))
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { name: 'Grace Hope' } } }),
  signOut: jest.fn(),
}))

import { fireEvent, render, screen, within } from '@testing-library/react'
import { BookMarked, LayoutDashboard } from 'lucide-react'
import { PortalShell } from '@/components/layout/PortalShell'

function renderShell() {
  return render(
    <PortalShell
      portalName="Member"
      homeHref="/client/dashboard"
      settingsHref="/client/dashboard/settings"
      roleLabel="Member"
      upgradeHref="/client/dashboard/upgrade"
      sections={[
        {
          label: 'My Space',
          items: [
            { name: 'Overview', href: '/client/dashboard', icon: LayoutDashboard },
            { name: 'Journal', href: '/client/dashboard/journal', icon: BookMarked },
          ],
        },
      ]}
    >
      <p>content</p>
    </PortalShell>
  )
}

describe('PortalShell', () => {
  it('shows the upgrade call-to-action in the sidebar and in the mobile header', () => {
    renderShell()
    const links = screen.getAllByRole('link', { name: /upgrade/i })
    expect(links.length).toBeGreaterThanOrEqual(2)
    for (const link of links) expect(link).toHaveAttribute('href', '/client/dashboard/upgrade')
  })

  it('gives small screens a working navigation menu', () => {
    renderShell()
    const toggle = screen.getByRole('button', { name: 'Open menu' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    const nav = screen.getByRole('navigation', { name: 'Member menu' })
    expect(within(nav).getByRole('link', { name: 'Journal' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(within(nav).getByRole('link', { name: 'Overview' }))
    expect(screen.queryByRole('navigation', { name: 'Member menu' })).toBeNull()
  })
})
