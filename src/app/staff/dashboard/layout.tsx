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
  LifeBuoy,
  Quote,
  HeartHandshake,
  ShoppingBag,
  FileText,
  Target,
  UsersRound,
  Store,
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
      { name: 'Groups', href: '/staff/dashboard/groups', icon: UsersRound },
      { name: 'Prayer Circles', href: '/staff/dashboard/prayer-circles', icon: HeartHandshake },
      { name: 'Friends', href: '/staff/dashboard/friends', icon: Users },
    ],
  },
  {
    label: 'Explore',
    items: [
      { name: 'Shop', href: '/staff/dashboard/shop', icon: ShoppingBag },
      { name: 'My Shop', href: '/staff/dashboard/my-shop', icon: Store },
      { name: 'Earnings', href: '/staff/dashboard/earnings', icon: Wallet },
      { name: 'Blog', href: '/staff/dashboard/blog', icon: FileText },
      { name: 'Events', href: '/staff/dashboard/events', icon: CalendarDays },
      { name: 'Programs', href: '/staff/dashboard/programs', icon: Target },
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
  {
    label: 'Community & Care',
    items: [
      { name: 'Testimonials', href: '/staff/dashboard/testimonials', icon: Quote },
      { name: 'Support', href: '/staff/dashboard/support', icon: LifeBuoy },
      {
        name: 'Start Your Restoration',
        href: '/staff/dashboard/start-your-restoration',
        icon: HeartHandshake,
        soon: true,
      },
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
        upgradeHref="/staff/dashboard/upgrade"
      >
        {children}
      </PortalShell>
      <Toaster />
    </AuthProvider>
  )
}
