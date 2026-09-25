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
  BookMarked,
  MessagesSquare,
  Sparkles,
} from 'lucide-react'
import { PortalShell, type PortalNavSection } from '@/components/layout/PortalShell'

const SECTIONS: PortalNavSection[] = [
  {
    label: 'My Space',
    items: [
      { name: 'Overview', href: '/client/dashboard', icon: LayoutDashboard },
      { name: 'ChatRestore', href: '/client/dashboard/chatrestore', icon: Sparkles },
      { name: 'Journal', href: '/client/dashboard/journal', icon: BookMarked },
      { name: 'Community', href: '/client/dashboard/community', icon: MessagesSquare },
    ],
  },
  {
    label: 'Explore',
    items: [
      { name: 'Shop', href: '/client/dashboard/shop', icon: ShoppingBag },
      { name: 'Blog', href: '/client/dashboard/blog', icon: FileText },
      { name: 'Events', href: '/client/dashboard/events', icon: CalendarDays },
      { name: 'Programs', href: '/client/dashboard/programs', icon: Target },
    ],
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
      >
        {children}
      </PortalShell>
      <Toaster />
    </AuthProvider>
  )
}
