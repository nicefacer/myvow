import { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import '../globals.css'
import { requireUser } from '@/lib/session'
import { grantedNavFor } from '@/lib/admin-pages/granted-nav'
import { AdminShell } from '@/components/layout/AdminShell'
import { StaffPortalChrome } from '@/components/layout/StaffPortalChrome'
import { AmbassadorPortalChrome } from '@/components/layout/AmbassadorPortalChrome'

/**
 * One URL, three shells. A page granted to a staff member or ambassador opens
 * in their own portal -- their sidebar, their furniture -- rather than in the
 * admin panel's chrome with every row they cannot use. Only an administrator
 * sees the admin shell, which is why this had to stop being a client component:
 * choosing needs the viewer's role, and a grant lookup reads the database.
 *
 * Signed-out visitors go to the admin login, the one the middleware sends them
 * to; it has already turned them away, so this is the second lock.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireUser('/auth/d/login')

  // The admin roles hold every page by role, so there is nothing to look up and
  // no reason to pay for the query.
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
    return <AdminShell>{children}</AdminShell>
  }

  if (user.role === 'STAFF') {
    const granted = await grantedNavFor(user)
    return (
      <AuthProvider>
        <StaffPortalChrome granted={granted}>{children}</StaffPortalChrome>
        <Toaster />
      </AuthProvider>
    )
  }

  if (user.role === 'VOLUNTEER') {
    const granted = await grantedNavFor(user)
    return (
      <AuthProvider>
        <AmbassadorPortalChrome granted={granted}>{children}</AmbassadorPortalChrome>
        <Toaster />
      </AuthProvider>
    )
  }

  // A role with no shell. Middleware and the per-page guard both refuse these,
  // so reaching here means one of them has been loosened; drawing the admin
  // shell as a fallback would turn that mistake into a visible admin sidebar.
  // Failing closed costs the stray visitor a redirect and nothing else.
  redirect('/unauthorized')
}
