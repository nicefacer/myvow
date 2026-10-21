'use client'

import { ReactNode } from 'react'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import '../../globals.css'
import {
  LayoutDashboard,
  ShoppingBag,
  FileText,
  Target,
  BookMarked,
  MessagesSquare,
  Sparkles,
  Users,
  LifeBuoy,
  Quote,
  HeartHandshake,
  UsersRound,
  GraduationCap,
  UserRound,
  Receipt,
  Scale,
} from 'lucide-react'
import { PortalShell, type PortalNavSection } from '@/components/layout/PortalShell'

const SECTIONS: PortalNavSection[] = [
  {
    label: 'My Space',
    items: [
      { name: 'Overview', href: '/client/dashboard', icon: LayoutDashboard },
      { name: 'ChatRestore', href: '/client/dashboard/chatrestore', icon: Sparkles },
      { name: 'Journal', href: '/client/dashboard/journal', icon: BookMarked },
      { name: 'My Courses', href: '/client/dashboard/courses', icon: GraduationCap },
      { name: 'Meet your coach', href: '/client/dashboard/meet-your-coach', icon: UserRound },
      { name: 'My Orders', href: '/client/dashboard/service-orders', icon: Receipt },
      { name: 'My Claims', href: '/client/dashboard/claims', icon: Scale },
      { name: 'Community', href: '/client/dashboard/community', icon: MessagesSquare },
      { name: 'Coach Forums', href: '/client/dashboard/coach-forums', icon: Users },
      { name: 'Groups', href: '/client/dashboard/groups', icon: UsersRound },
      { name: 'Prayer Circles', href: '/client/dashboard/prayer-circles', icon: HeartHandshake },
      { name: 'Friends', href: '/client/dashboard/friends', icon: Users },
    ],
  },
  {
    label: 'Explore',
    items: [
      { name: 'Shop', href: '/client/dashboard/shop', icon: ShoppingBag },
      { name: 'Blog', href: '/client/dashboard/blog', icon: FileText },
      { name: 'Programs', href: '/client/dashboard/programs', icon: Target },
      { name: 'Testimonials', href: '/client/dashboard/testimonials', icon: Quote },
      {
        name: 'Start Your Restoration',
        href: '/client/dashboard/start-your-restoration',
        icon: HeartHandshake,
        soon: true,
      },
    ],
  },
  {
    label: 'Help',
    items: [{ name: 'Support', href: '/client/dashboard/support', icon: LifeBuoy }],
  },
]

export default function ClientDashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <PortalShell
        portalName="Member"
        homeHref="/client/dashboard"
        settingsHref="/client/dashboard/settings"
        roleLabel="Member"
        sections={SECTIONS}
        upgradeHref="/client/dashboard/upgrade"
        notificationsHref="/client/dashboard/notifications"
      >
        {children}
      </PortalShell>
      <Toaster />
    </AuthProvider>
  )
}
