import { ReactNode } from 'react'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import '../../globals.css'
import { requireUser } from '@/lib/session'
import { grantedNavFor } from '@/lib/admin-pages/granted-nav'
import { AmbassadorPortalChrome } from '@/components/layout/AmbassadorPortalChrome'

export default async function AmbassadorDashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser('/auth/a/login')
  const granted = await grantedNavFor(user)

  return (
    <AuthProvider>
      <AmbassadorPortalChrome granted={granted}>{children}</AmbassadorPortalChrome>
      <Toaster />
    </AuthProvider>
  )
}
