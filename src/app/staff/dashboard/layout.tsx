import { ReactNode } from 'react'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import '../../globals.css'
import { requireUser } from '@/lib/session'
import { grantedNavFor } from '@/lib/admin-pages/granted-nav'
import { StaffPortalChrome } from '@/components/layout/StaffPortalChrome'

export default async function StaffDashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser('/auth/s/login')
  const granted = await grantedNavFor(user)

  return (
    <AuthProvider>
      <StaffPortalChrome granted={granted}>{children}</StaffPortalChrome>
      <Toaster />
    </AuthProvider>
  )
}
