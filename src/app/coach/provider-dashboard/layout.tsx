'use client'

import '../../globals.css'
import Link from 'next/link'
import { signOut } from 'next-auth/react'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import { PresenceHeartbeat } from '@/components/presence/PresenceHeartbeat'
import { PortalAccountCard } from '@/components/coach/PortalAccountCard'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useState, Suspense } from 'react'
import { 
  LayoutDashboard, 
  Video, 
  BookOpen, 
  Users, 
  DollarSign, 
  Calendar,
  Settings,
  MessageSquare,
  LogOut,
  Sparkles,
  ShieldAlert,
  FileText,
  Target,
  ShoppingCart,
  Ticket,
  BookMarked,
  MessagesSquare,
  Tag,
  GraduationCap,
  ShieldCheck,
  ClipboardList,
  Quote,
  Scale,
  Menu,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

const navigation = [
  { name: 'Overview', href: '/coach/provider-dashboard', icon: LayoutDashboard },
  { name: 'My Schedule', href: '/coach/provider-dashboard/schedule', icon: Calendar },
  { name: 'My Bookings', href: '/coach/provider-dashboard/bookings', icon: ClipboardList },
  { name: 'Testimonials', href: '/coach/provider-dashboard/testimonials', icon: Quote },
  { name: 'My Courses', href: '/coach/provider-dashboard/courses', icon: BookOpen },
  { name: 'My Trainings', href: '/coach/provider-dashboard/training', icon: GraduationCap },
  { name: 'My Forum', href: '/coach/provider-dashboard/community', icon: Users },
  { name: 'Community', href: '/coach/provider-dashboard/global-community', icon: MessagesSquare },
  { name: 'Journal', href: '/coach/provider-dashboard/journal', icon: BookMarked },
  { name: 'ChatRestore', href: '/coach/provider-dashboard/ai', icon: Sparkles },
  { name: 'My Services', href: '/coach/provider-dashboard/pricing', icon: Tag },
  { name: 'Earnings', href: '/coach/provider-dashboard/earnings', icon: DollarSign },
  { name: 'Claims', href: '/coach/provider-dashboard/claims', icon: Scale },
  { name: 'Messages', href: '/coach/provider-dashboard/messages', icon: MessageSquare },
  { name: 'Group Oversight', href: '/coach/provider-dashboard/group-oversight', icon: ShieldCheck },
]

const contentNavigation = [
  { name: 'Blog Posts', href: '/coach/provider-dashboard/blog', icon: FileText },
  { name: 'Programs', href: '/coach/provider-dashboard/programs', icon: Target },
  { name: 'Events', href: '/coach/provider-dashboard/events', icon: Ticket },
  { name: 'My Shop', href: '/coach/provider-dashboard/shop', icon: ShoppingCart },
]

function AdminAuditBanner() {
  const searchParams = useSearchParams()
  const asTenant = searchParams.get('asTenant')
  
  if (!asTenant) return null;
  
  return (
    <div role="status" className="bg-red-600 text-white px-4 py-2 text-sm font-medium flex items-center justify-center gap-2 text-center">
      <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
      ADMIN AUDIT MODE: You are currently viewing the dashboard for coach ID {asTenant}.
    </div>
  )
}

type NavItem = { name: string; href: string; icon: LucideIcon }

/** "My Practice" items match their own path only; content sections match sub-pages too. */
const NAV_GROUPS: { label: string; items: NavItem[]; exact: boolean }[] = [
  { label: 'My Practice', items: navigation, exact: true },
  { label: 'Content Creation', items: contentNavigation, exact: false },
]

function NavLinks({ pathname, variant, onNavigate }: { pathname: string; variant: 'sidebar' | 'mobile'; onNavigate?: () => void }) {
  return (
    <>
      {NAV_GROUPS.map((group, gi) => (
        <div key={group.label} className={gi > 0 ? (variant === 'sidebar' ? 'mt-8' : 'mt-4') : ''}>
          <p
            className={
              variant === 'sidebar'
                ? 'mb-4 px-3 text-xs font-semibold text-plum-400 uppercase tracking-wider'
                : 'px-2 mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500'
            }
          >
            {group.label}
          </p>
          {group.items.map((item) => {
            const isActive = group.exact ? pathname === item.href : pathname.startsWith(item.href)
            return (
              <Link
                key={item.name}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? 'page' : undefined}
                className={
                  variant === 'sidebar'
                    ? `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                        isActive ? 'bg-plum-800 text-white shadow-sm' : 'text-plum-200 hover:bg-plum-950/50 hover:text-white'
                      }`
                    : `flex min-h-[44px] items-center gap-3 px-2 py-2.5 rounded-lg text-sm font-medium ${
                        isActive ? 'bg-mv-mist text-mv-plum' : 'text-slate-700 hover:bg-slate-50'
                      }`
                }
              >
                <item.icon
                  aria-hidden="true"
                  className={variant === 'sidebar' ? `w-5 h-5 ${isActive ? 'text-white' : 'text-plum-400'}` : 'w-4 h-4'}
                />
                {item.name}
              </Link>
            )
          })}
        </div>
      ))}
    </>
  )
}

export default function ProviderLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => setMenuOpen(false), [pathname])
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])

  return (
    <AuthProvider>
    <PresenceHeartbeat />
    <div className="flex h-dvh bg-slate-50 overflow-hidden font-sans">
      {/* Sidebar */}
      <aside className="w-64 bg-plum-950 text-slate-300 flex-col hidden md:flex">
        <div className="h-16 flex items-center px-6 border-b border-plum-950/50 bg-plum-950">
          <Link href="/coach/provider-dashboard" className="font-serif font-bold text-xl text-white tracking-tight flex items-center gap-2">
            Coach <span className="text-plum-400 font-sans font-semibold text-sm bg-plum-950/50 px-2 py-1 rounded-lg">Portal</span>
          </Link>
        </div>

        <nav aria-label="Coach navigation" className="flex-1 overflow-y-auto py-6 px-4 space-y-1 scrollbar-thin scrollbar-thumb-plum-900">
          <NavLinks pathname={pathname} variant="sidebar" />
        </nav>

        <div className="p-4 border-t border-plum-950/50 space-y-2 bg-plum-950">
          <PortalAccountCard />
          <Link href="/coach/provider-dashboard/settings" className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-plum-200 hover:bg-plum-950/50 transition-colors">
            <Settings className="w-4 h-4 text-plum-400" aria-hidden="true" />
            Settings
          </Link>
          <button type="button" onClick={() => signOut({ callbackUrl: '/' })} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-plum-200 hover:bg-rose-500/10 hover:text-rose-400 transition-colors">
            <LogOut className="w-4 h-4 text-plum-400" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex-1 min-w-0 flex flex-col h-dvh overflow-hidden">
        <Suspense fallback={null}>
          <AdminAuditBanner />
        </Suspense>
        {/* Top bar: menu + portal name on mobile, the notification bell everywhere (Slice 25b). */}
        <header className="h-16 md:h-14 shrink-0 bg-white border-b border-slate-200 flex items-center gap-2 md:justify-end px-3 sm:px-6 md:px-8">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-controls="coach-mobile-nav"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            className="md:hidden p-2.5 rounded-lg text-slate-700 hover:bg-slate-100"
          >
            {menuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </button>
          <Link href="/coach/provider-dashboard" className="flex-1 min-w-0 truncate font-serif font-bold text-xl text-slate-900 md:hidden">
            Coach Portal
          </Link>
          <NotificationBell centerHref="/coach/provider-dashboard/notifications" />
        </header>

        {menuOpen && (
          <nav
            id="coach-mobile-nav"
            aria-label="Coach menu"
            className="md:hidden border-b border-slate-200 bg-white px-4 py-3 max-h-[70dvh] overflow-y-auto overscroll-contain"
          >
            <NavLinks pathname={pathname} variant="mobile" onNavigate={() => setMenuOpen(false)} />
            <div className="mt-4 border-t border-slate-100 pt-3 flex gap-2">
              <Link
                href="/coach/provider-dashboard/settings"
                onClick={() => setMenuOpen(false)}
                className="flex-1 text-center rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-700"
              >
                Settings
              </Link>
              <button
                type="button"
                onClick={() => signOut({ callbackUrl: '/' })}
                className="flex-1 rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-700"
              >
                Sign out
              </button>
            </div>
          </nav>
        )}

        {/* Scrollable content area */}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto overscroll-contain bg-slate-50 p-4 sm:p-6 md:p-8 focus:outline-none">
          <div className="max-w-6xl mx-auto min-w-0">
            {children}
          </div>
        </main>
      </div>
    </div>
    <Toaster />
    </AuthProvider>
  )
}
