'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard, Users, ShoppingBag, BookOpen, Calendar,
  BarChart3, Image, UserCheck, Wallet, ChevronLeft, ChevronRight, Menu,
  HeartHandshake, GraduationCap, Zap, ShieldCheck, FileText, Settings, Mail,
  BookMarked, MessagesSquare, Milestone, ArrowUpRight, Gauge, ScrollText, DoorOpen, ClipboardCheck, Megaphone,
  CalendarCheck
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { RoleSwitcher } from '@/components/layout/RoleSwitcher'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import '../globals.css'

interface AdminNavItem {
  href: string
  icon: LucideIcon
  label: string
  /**
   * Set on the one destination that is outside the /admin layout, so the row
   * can say so before it is clicked rather than the chrome changing unexplained
   * afterwards.
   */
  leavesAdmin?: boolean
}

const ADMIN_NAV: AdminNavItem[] = [
  { href: '/admin', icon: LayoutDashboard, label: 'Dashboard' },
  { href: '/admin/mission-critical', icon: BarChart3, label: 'Mission-Critical Metrics' },
  { href: '/admin/chatrestore-quality', icon: ShieldCheck, label: 'ChatRestore: Quality' },
  { href: '/admin/chatrestore-pathways', icon: FileText, label: 'ChatRestore: Pathways' },
  // The queue itself lives in the staff tree, because STAFF works it and the
  // /admin tree admits only ADMIN and SUPER_ADMIN. Linked directly rather than
  // through the /admin/chatrestore-cases redirect so the sidebar does not cost
  // an extra hop.
  //
  // `leavesAdmin` is why it is marked. This is the one item that navigates out
  // of the /admin layout, so following it takes the admin sidebar away and puts
  // the staff chrome in its place. That is the accepted cost of having one
  // queue instead of two, but an admin who clicks a sidebar link and watches
  // the sidebar disappear has every reason to read it as a bug and go looking
  // for the page that broke -- so the row says beforehand that it is going
  // somewhere else.
  {
    href: '/staff/dashboard/reviews',
    icon: HeartHandshake,
    label: 'ChatRestore: Case Reviews',
    leavesAdmin: true,
  },
  // The supply side of the case-review queue above: approved pastoral coaches
  // and their caseloads. Kept inside /admin (ADMIN and SUPER_ADMIN only) because
  // it is read-only oversight, not a step staff take to route a case.
  { href: '/admin/on-demand-pastors', icon: Gauge, label: 'Pastoral Coach Supply' },
  { href: '/admin/chatrestore-moderation', icon: Users, label: 'ChatRestore: Moderation' },
  { href: '/admin/chatrestore-revenue', icon: Wallet, label: 'ChatRestore: Revenue' },
  { href: '/admin/chatrestore-milestones', icon: Milestone, label: 'ChatRestore: Milestones' },
  // Leads from the public /church form. Nothing emails them anywhere, so this
  // is the only place they surface.
  { href: '/admin/church-briefings', icon: HeartHandshake, label: 'Church Briefing Requests' },
  // Messages from the public /contact form. Same reasoning: nothing emails
  // them anywhere, so this is the only place they surface. Some are marked as
  // counseling or prayer requests, so the queue is not purely administrative.
  { href: '/admin/contact-messages', icon: Mail, label: 'Contact Messages' },
  { href: '/admin/broadcast', icon: Megaphone, label: 'Broadcast' },
  { href: '/admin/access-grants', icon: ShieldCheck, label: 'Access Grants' },
  { href: '/admin/journal', icon: BookMarked, label: 'Journal' },
  { href: '/admin/community', icon: MessagesSquare, label: 'Community' },
  { href: '/admin/community-rooms', icon: DoorOpen, label: 'Community Rooms' },
  { href: '/admin/group-applications', icon: ClipboardCheck, label: 'Group Applications' },
  { href: '/admin/group-oversight', icon: ShieldCheck, label: 'Group Oversight' },
  { href: '/admin/content-approval', icon: ShieldCheck, label: 'Content Approval' },
  { href: '/admin/promotions', icon: ArrowUpRight, label: 'Promotion Requests' },
  { href: '/admin/community-moderation', icon: ShieldCheck, label: 'Community Moderation' },
  { href: '/admin/prayer-circles', icon: HeartHandshake, label: 'Prayer Circles' },
  { href: '/admin/contents-management', icon: FileText, label: 'Contents Management' },
  { href: '/admin/boost-pricing', icon: Zap, label: 'Boost Pricing' },
  { href: '/admin/bookings', icon: CalendarCheck, label: 'Bookings' },
  { href: '/admin/orders', icon: ShoppingBag, label: 'Orders' },
  { href: '/admin/products', icon: ShoppingBag, label: 'Products' },
  { href: '/admin/shop-fee', icon: Wallet, label: 'Shop Fee' },
  { href: '/admin/wallets', icon: Wallet, label: 'Wallets' },
  // No money leaves MyVow without a named person approving it here (D4), so
  // this row is the only route to the payout queue: nothing else in the app
  // shows a payoutId, which the authorise and reject routes both need.
  { href: '/admin/payouts', icon: ArrowUpRight, label: 'Withdrawals' },
  { href: '/admin/events', icon: Calendar, label: 'Events' },
  { href: '/admin/blog', icon: BookOpen, label: 'Blog' },
  { href: '/admin/volunteers', icon: HeartHandshake, label: 'Volunteers' },
  { href: '/admin/beneficiaries', icon: UserCheck, label: 'Beneficiaries' },
  { href: '/admin/coaches', icon: GraduationCap, label: 'Coaches' },
  { href: '/admin/course-reviews', icon: ShieldCheck, label: 'Course Reviews' },
  { href: '/admin/course-sales', icon: Wallet, label: 'Course Sales' },
  { href: '/admin/staff', icon: Users, label: 'Staff' },
  { href: '/admin/payroll', icon: Wallet, label: 'Payroll' },
  { href: '/admin/users', icon: Users, label: 'Users' },
  { href: '/admin/media', icon: Image, label: 'Media' },
  { href: '/admin/reports', icon: BarChart3, label: 'Reports' },
  { href: '/admin/audit-log', icon: ScrollText, label: 'Audit Log' },
  { href: '/admin/settings', icon: Settings, label: 'Settings' },
]

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <AuthProvider>
    <div className="flex min-h-screen">
      {/* Mobile sidebar toggle */}
      <Button
        variant="ghost"
        size="icon"
        className="fixed top-20 left-2 z-50 lg:hidden"
        onClick={() => setMobileOpen(!mobileOpen)}
      >
        <Menu className="h-5 w-5" />
      </Button>

      {/* Sidebar */}
      <aside
        className={cn(
          'bg-gray-900 text-gray-300 transition-all duration-300 flex flex-col',
          collapsed ? 'w-16' : 'w-60',
          'fixed lg:sticky top-0 h-screen z-40',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        <div className={cn('flex items-center border-b border-gray-800 h-14', collapsed ? 'justify-center px-2' : 'justify-between px-4')}>
          {!collapsed && (
            <Link href="/admin" className="text-white font-bold text-sm flex items-center gap-2">
              <LayoutDashboard className="h-5 w-5 text-rose-400" />Admin Panel
            </Link>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="text-gray-400 hover:text-white hidden lg:flex"
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </Button>
        </div>
        
        <div className={cn("p-4 border-b border-gray-800", collapsed && "hidden")}>
          <RoleSwitcher />
        </div>

        <nav className="flex-1 py-4 space-y-1 overflow-y-auto">
          {ADMIN_NAV.map((item) => {
            const active = pathname === item.href || (item.href !== '/admin' && pathname.startsWith(item.href + '/'))
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  'flex items-center gap-3 px-4 py-2.5 text-sm transition-colors',
                  active
                    ? 'bg-plum-800/20 text-rose-400 border-r-2 border-rose-400'
                    : 'hover:bg-gray-800 hover:text-white',
                  collapsed && 'justify-center px-2'
                )}
                title={
                  item.leavesAdmin
                    ? `${item.label} (opens in the staff area, outside the admin panel)`
                    : collapsed
                      ? item.label
                      : undefined
                }
              >
                <item.icon className="h-4 w-4 flex-shrink-0" />
                {!collapsed && <span>{item.label}</span>}
                {/*
                  The affordance for the one link that changes the chrome. It
                  reads as "this goes somewhere else" the way an external-link
                  mark does, so the admin sidebar vanishing on arrival is the
                  announced outcome rather than a page that looks broken. The
                  title above says it in words for anyone who cannot see the
                  mark, and it is kept when collapsed because that is exactly
                  when the label is not there to explain it.
                */}
                {item.leavesAdmin && (
                  <ArrowUpRight
                    aria-hidden="true"
                    className={cn('h-3 w-3 flex-shrink-0 opacity-60', !collapsed && 'ml-auto')}
                  />
                )}
              </Link>
            )
          })}
        </nav>

        <div className={cn('border-t border-gray-800 p-4', collapsed && 'p-2')}>
          {!collapsed && (
            <Link href="/" className="text-xs text-gray-500 hover:text-gray-300 transition-colors">
              ← Back to Site
            </Link>
          )}
        </div>
      </aside>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 bg-black/50 z-30 lg:hidden" onClick={() => setMobileOpen(false)} />
      )}

      {/* Main content */}
      <main className="flex-1 bg-gray-50 min-h-screen">
        {/* Notification bell (Slice 25b); left padding on mobile clears the fixed menu toggle. */}
        <div className="flex h-14 items-center justify-end border-b border-gray-200 bg-white px-6 lg:px-8">
          <NotificationBell centerHref="/admin/notifications" />
        </div>
        <div className="p-6 lg:p-8">{children}</div>
      </main>
    </div>
    <Toaster />
    </AuthProvider>
  )
}
