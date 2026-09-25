'use client'

import { ReactNode } from 'react'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import '../../globals.css'
import {
  LayoutDashboard,
  Users,
  CalendarDays,
  ClipboardList,
  Wallet,
  BookMarked,
  MessagesSquare,
  Sparkles,
} from 'lucide-react'
import { PortalShell, type PortalNavSection } from '@/components/layout/PortalShell'

const SECTIONS: PortalNavSection[] = [
  {
    label: 'My Work',
    items: [
      { name: 'Overview', href: '/staff/dashboard', icon: LayoutDashboard },
      { name: 'ChatRestore', href: '/staff/dashboard/chatrestore', icon: Sparkles },
      { name: 'Journal', href: '/staff/dashboard/journal', icon: BookMarked },
      { name: 'Community', href: '/staff/dashboard/community', icon: MessagesSquare },
    ],
  },
  {
    label: 'Administration',
    items: [
      { name: 'Beneficiaries', href: '/admin/beneficiaries', icon: Users },
      { name: 'Events', href: '/admin/events', icon: CalendarDays },
      { name: 'Programs', href: '/admin/reports', icon: ClipboardList },
      { name: 'My Payroll', href: '/admin/payroll', icon: Wallet },
    ],
  },
]

export default function StaffDashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <PortalShell
        portalName="Staff"
        homeHref="/staff/dashboard"
        settingsHref="/staff/dashboard/settings"
        roleLabel="Staff"
        sections={SECTIONS}
      >
        {children}
      </PortalShell>
      <Toaster />
    </AuthProvider>
  )
}
