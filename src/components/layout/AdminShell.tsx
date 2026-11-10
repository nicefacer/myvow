'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard, Users, ShoppingBag, BookOpen, Calendar,
  BarChart3, Image, UserCheck, Wallet, ChevronLeft, ChevronRight, Menu,
  HeartHandshake, GraduationCap, Zap, ShieldCheck, FileText, Settings, Mail,
  BookMarked, MessagesSquare, Milestone, ArrowUpRight, Gauge, ScrollText, DoorOpen, ClipboardCheck, Megaphone,
  CalendarCheck, Landmark, ListTodo
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { RoleSwitcher } from '@/components/layout/RoleSwitcher'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import { NotificationBell } from '@/components/notifications/NotificationBell'

interface AdminNavItem {
  href: string
  icon: LucideIcon
  label: string
}

const ADMIN_NAV: AdminNavItem[] = [
  { href: '/admin', icon: LayoutDashboard, label: 'Dashboard' },
  { href: '/admin/mission-critical', icon: BarChart3, label: 'Mission-Critical Metrics' },
  // The planning documents behind what gets built next, with what each one
  // would commit us to. Admin-only and absent from the admin-page registry on
  // purpose: these are internal drafts carrying proposed prices, claims not yet
  // audited against the code, and the content plan.
  { href: '/admin/to-do-next', icon: ListTodo, label: 'To Do NEXT' },
  // The commercial half of the same question: unit economics, margins, burn
  // and runway. Admin-only, like every other money surface -- it is absent
  // from the admin-page registry on purpose.
  { href: '/admin/finance-report', icon: Landmark, label: 'FinanceReport' },
  { href: '/admin/chatrestore-quality', icon: ShieldCheck, label: 'ChatRestore: Quality' },
  { href: '/admin/chatrestore-pathways', icon: FileText, label: 'ChatRestore: Pathways' },
  { href: '/admin/chatrestore-cases', icon: HeartHandshake, label: 'ChatRestore: Case Reviews' },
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

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  // The phone drawer always shows labels; collapsing to icons is a desktop preference.
  const iconOnly = collapsed && !mobileOpen

  // Escape closes the mobile drawer, like any other overlay.
  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  return (
    <AuthProvider>
    <div className="flex min-h-screen">
      {/* Mobile sidebar toggle */}
      <Button
        variant="ghost"
        size="icon"
        className="fixed top-2 left-2 z-50 lg:hidden"
        aria-label={mobileOpen ? 'Close admin menu' : 'Open admin menu'}
        aria-expanded={mobileOpen}
        aria-controls="admin-sidebar"
        onClick={() => setMobileOpen(!mobileOpen)}
      >
        <Menu className="h-5 w-5" aria-hidden="true" />
      </Button>

      {/* Sidebar */}
      <aside
        id="admin-sidebar"
        aria-label="Admin navigation"
        className={cn(
          'bg-gray-900 text-gray-300 transition-all duration-300 flex flex-col',
          iconOnly ? 'w-16' : 'w-60',
          'fixed lg:sticky top-0 h-dvh z-40 pb-[env(safe-area-inset-bottom)]',
          // Off-canvas links must not be reachable by Tab while the drawer is shut.
          mobileOpen ? 'translate-x-0' : '-translate-x-full max-lg:invisible lg:translate-x-0'
        )}
      >
        <div className={cn('flex items-center border-b border-gray-800 h-14', iconOnly ? 'justify-center px-2' : 'justify-between px-4')}>
          {!iconOnly && (
            <Link href="/admin" className="text-white font-bold text-sm flex items-center gap-2">
              <LayoutDashboard className="h-5 w-5 text-rose-400" />Admin Panel
            </Link>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="text-gray-400 hover:text-white hidden lg:flex"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </Button>
        </div>
        
        <div className={cn("p-4 border-b border-gray-800", iconOnly && "hidden")}>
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
                aria-current={active ? 'page' : undefined}
                aria-label={iconOnly ? item.label : undefined}
                className={cn(
                  'flex items-center gap-3 px-4 py-2.5 text-sm transition-colors',
                  active
                    ? 'bg-plum-800/20 text-rose-400 border-r-2 border-rose-400'
                    : 'hover:bg-gray-800 hover:text-white',
                  iconOnly && 'justify-center px-2'
                )}
                title={iconOnly ? item.label : undefined}
              >
                <item.icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                {!iconOnly && <span>{item.label}</span>}
              </Link>
            )
          })}
        </nav>

        <div className={cn('border-t border-gray-800 p-4', iconOnly && 'p-2')}>
          {!iconOnly && (
            <Link href="/" className="text-xs text-gray-500 hover:text-gray-300 transition-colors">
              ← Back to Site
            </Link>
          )}
        </div>
      </aside>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 bg-black/50 z-30 lg:hidden" aria-hidden="true" onClick={() => setMobileOpen(false)} />
      )}

      {/* Main content */}
      <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 bg-gray-50 min-h-screen focus:outline-none">
        {/* Notification bell (Slice 25b); left padding on mobile clears the fixed menu toggle. */}
        <div className="flex h-14 items-center justify-end border-b border-gray-200 bg-white pl-14 pr-4 sm:pr-6 lg:px-8">
          <NotificationBell centerHref="/admin/notifications" />
        </div>
        <div className="p-4 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
    <Toaster />
    </AuthProvider>
  )
}
