import { ReactNode } from 'react'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import '../../globals.css'
import { requireUser } from '@/lib/session'
import { grantedPageKeys } from '@/lib/admin-pages/grants'
import { ADMIN_PAGES } from '@/lib/admin-pages/registry'
import { AmbassadorPortalChrome } from '@/components/layout/AmbassadorPortalChrome'
import type { GrantedPageView } from '@/components/layout/granted-admin-section'

export default async function AmbassadorDashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser('/auth/a/login')
  const held = new Set(await grantedPageKeys(user.id))

  // Filtering ADMIN_PAGES, not the held keys, is what puts the rows in registry
  // order. A page only shows if it is wired and offered to this role: a grant row
  // can exist for a page the guard will refuse, and a link that lands on
  // /unauthorized is the dead link this section replaced.
  // `icon` stays a string: this prop crosses to a client component.
  const granted: GrantedPageView[] = ADMIN_PAGES.filter(
    (p) => held.has(p.key) && p.wired && (p.portals as readonly string[]).includes(user.role)
  ).map(({ key, href, label, icon }) => ({ key, href, label, icon }))

  return (
    <AuthProvider>
      <AmbassadorPortalChrome granted={granted}>{children}</AmbassadorPortalChrome>
      <Toaster />
    </AuthProvider>
  )
}
