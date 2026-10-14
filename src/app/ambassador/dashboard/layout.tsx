'use client'

import { ReactNode } from 'react'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import '../../globals.css'
import {
  LayoutDashboard,
  ShoppingBag,
  FileText,
  CalendarDays,
  Target,
  Users,
  BookMarked,
  MessagesSquare,
  Sparkles,
  LifeBuoy,
  Quote,
  HeartHandshake,
  UsersRound,
  ShieldCheck,
  Store,
  Wallet,
} from 'lucide-react'
import { PortalShell, type PortalNavSection } from '@/components/layout/PortalShell'

const SECTIONS: PortalNavSection[] = [
  {
    label: 'My Space',
    items: [
      { name: 'Overview', href: '/ambassador/dashboard', icon: LayoutDashboard },
      { name: 'ChatRestore', href: '/ambassador/dashboard/chatrestore', icon: Sparkles },
      { name: 'Journal', href: '/ambassador/dashboard/journal', icon: BookMarked },
      { name: 'Community', href: '/ambassador/dashboard/community', icon: MessagesSquare },
      { name: 'Groups', href: '/ambassador/dashboard/groups', icon: UsersRound },
      { name: 'Prayer Circles', href: '/ambassador/dashboard/prayer-circles', icon: HeartHandshake },
      { name: 'Friends', href: '/ambassador/dashboard/friends', icon: Users },
      { name: 'Group Oversight', href: '/oversight/groups', icon: ShieldCheck },
    ],
  },
  {
    label: 'Outreach',
    items: [
      { name: 'Referrals', href: '/ambassador/dashboard/referrals', icon: Users },
      { name: 'Blog Drafts', href: '/ambassador/dashboard/blog', icon: FileText },
      { name: 'Host Events', href: '/ambassador/dashboard/events', icon: CalendarDays },
      { name: 'Shop / Merch', href: '/ambassador/dashboard/shop', icon: ShoppingBag },
      { name: 'My Shop', href: '/ambassador/dashboard/my-shop', icon: Store },
      { name: 'Earnings', href: '/ambassador/dashboard/earnings', icon: Wallet },
      { name: 'Programs', href: '/ambassador/dashboard/programs', icon: Target },
      { name: 'Testimonials', href: '/ambassador/dashboard/testimonials', icon: Quote },
      {
        name: 'Start Your Restoration',
        href: '/ambassador/dashboard/start-your-restoration',
        icon: HeartHandshake,
        soon: true,
      },
    ],
  },
  {
    label: 'Help',
    items: [{ name: 'Support', href: '/ambassador/dashboard/support', icon: LifeBuoy }],
  },
]

export default function AmbassadorDashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <PortalShell
        portalName="Ambassador"
        homeHref="/ambassador/dashboard"
        settingsHref="/ambassador/dashboard/settings"
        roleLabel="Ambassador"
        sections={SECTIONS}
        upgradeHref="/ambassador/dashboard/upgrade"
      >
        {children}
      </PortalShell>
      <Toaster />
    </AuthProvider>
  )
}
