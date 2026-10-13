'use client'

import '../../globals.css'
import Link from 'next/link'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import { PresenceHeartbeat } from '@/components/presence/PresenceHeartbeat'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { usePathname, useSearchParams } from 'next/navigation'
import { 
  LayoutDashboard, 
  Video, 
  BookOpen, 
  Users, 
  DollarSign, 
  Calendar,
  CalendarCheck,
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
} from 'lucide-react'

const navigation = [
  { name: 'Overview', href: '/coach/provider-dashboard', icon: LayoutDashboard },
  { name: 'My Bookings', href: '/coach/provider-dashboard/bookings', icon: CalendarCheck },
  { name: 'My Schedule', href: '/coach/provider-dashboard/schedule', icon: Calendar },
  { name: 'My Courses', href: '/coach/provider-dashboard/courses', icon: BookOpen },
  { name: 'My Trainings', href: '/coach/provider-dashboard/training', icon: GraduationCap },
  { name: 'My Forum', href: '/coach/provider-dashboard/community', icon: Users },
  { name: 'Community', href: '/coach/provider-dashboard/global-community', icon: MessagesSquare },
  { name: 'Journal', href: '/coach/provider-dashboard/journal', icon: BookMarked },
  { name: 'ChatRestore', href: '/coach/provider-dashboard/ai', icon: Sparkles },
  { name: 'My Services', href: '/coach/provider-dashboard/pricing', icon: Tag },
  { name: 'Earnings', href: '/coach/provider-dashboard/earnings', icon: DollarSign },
  { name: 'Messages', href: '/coach/provider-dashboard/messages', icon: MessageSquare },
  { name: 'Group Oversight', href: '/coach/provider-dashboard/group-oversight', icon: ShieldCheck },
]

const contentNavigation = [
  { name: 'Blog Posts', href: '/coach/provider-dashboard/blog', icon: FileText },
  { name: 'Programs', href: '/coach/provider-dashboard/programs', icon: Target },
  { name: 'Events', href: '/coach/provider-dashboard/events', icon: Ticket },
  { name: 'Shop Products', href: '/coach/provider-dashboard/shop', icon: ShoppingCart },
]

import { Suspense } from 'react'

function AdminAuditBanner() {
  const searchParams = useSearchParams()
  const asTenant = searchParams.get('asTenant')
  
  if (!asTenant) return null;
  
  return (
    <div className="bg-red-600 text-white px-4 py-2 text-sm font-medium flex items-center justify-center gap-2">
      <ShieldAlert className="w-4 h-4" />
      ADMIN AUDIT MODE: You are currently viewing the dashboard for coach ID {asTenant}.
    </div>
  )
}

export default function ProviderLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()

  return (
    <AuthProvider>
    <PresenceHeartbeat />
    <div className="flex h-screen bg-slate-50 overflow-hidden font-sans">
      <Suspense fallback={null}>
        <AdminAuditBanner />
      </Suspense>
      {/* Sidebar */}
      <aside className="w-64 bg-plum-950 text-slate-300 flex flex-col hidden md:flex">
        <div className="h-16 flex items-center gap-2 pl-6 pr-3 border-b border-plum-950/50 bg-plum-950">
          <Link href="/coach/provider-dashboard" className="font-serif font-bold text-xl text-white tracking-tight flex flex-1 min-w-0 items-center gap-2">
            Coach <span className="text-plum-400 font-sans font-semibold text-sm bg-plum-950/50 px-2 py-1 rounded-lg">Portal</span>
          </Link>
          <NotificationBell allHref="/notifications" tone="dark" />
        </div>
        
        <div className="flex-1 overflow-y-auto py-6 px-4 space-y-1 scrollbar-thin scrollbar-thumb-plum-900">
          <div className="mb-6 px-3">
            <p className="text-xs font-semibold text-plum-400 uppercase tracking-wider mb-2">My Practice</p>
          </div>
          {navigation.map((item) => {
            const isActive = pathname === item.href
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`
                  flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors
                  ${isActive 
                    ? 'bg-plum-800 text-white shadow-sm' 
                    : 'text-plum-200 hover:bg-plum-950/50 hover:text-white'
                  }
                `}
              >
                <item.icon className={`w-5 h-5 ${isActive ? 'text-white' : 'text-plum-400'}`} />
                {item.name}
              </Link>
            )
          })}
          
          <div className="mt-8 mb-4 px-3">
            <p className="text-xs font-semibold text-plum-400 uppercase tracking-wider mb-2">Content Creation</p>
          </div>
          {contentNavigation.map((item) => {
            const isActive = pathname.startsWith(item.href)
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`
                  flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors
                  ${isActive 
                    ? 'bg-plum-800 text-white shadow-sm' 
                    : 'text-plum-200 hover:bg-plum-950/50 hover:text-white'
                  }
                `}
              >
                <item.icon className={`w-5 h-5 ${isActive ? 'text-white' : 'text-plum-400'}`} />
                {item.name}
              </Link>
            )
          })}
        </div>

        <div className="p-4 border-t border-plum-950/50 space-y-2 bg-plum-950">
          <div className="flex items-center gap-3 px-3 py-3 mb-2 bg-plum-950/30 rounded-xl border border-plum-900/50">
            <div className="w-8 h-8 rounded-full bg-plum-600 overflow-hidden shrink-0">
               {/* eslint-disable-next-line @next/next/no-img-element -- 32px remote avatar */}
               <img src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=100&q=80" alt="Avatar" className="w-full h-full object-cover" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">Dr. Sarah J.</p>
              <p className="text-xs text-plum-400 truncate">Professional Coach</p>
            </div>
          </div>
          <Link href="/coach/provider-dashboard/settings" className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-plum-200 hover:bg-plum-950/50 transition-colors">
            <Settings className="w-4 h-4 text-plum-400" />
            Settings
          </Link>
          <button className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-plum-200 hover:bg-rose-500/10 hover:text-rose-400 transition-colors">
            <LogOut className="w-4 h-4 text-plum-400" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden">
        {/* Header for mobile */}
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6 md:hidden">
           <Link href="/coach/provider-dashboard" className="font-serif font-bold text-xl text-slate-900">
            Coach Portal
          </Link>
          <NotificationBell allHref="/notifications" />
        </header>

        {/* Scrollable content area */}
        <div className="flex-1 overflow-y-auto bg-slate-50 p-6 md:p-8">
          <div className="max-w-6xl mx-auto">
            {children}
          </div>
        </div>
      </main>
    </div>
    <Toaster />
    </AuthProvider>
  )
}
