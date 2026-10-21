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
} from 'lucide-react'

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
        <div className="h-16 flex items-center px-6 border-b border-plum-950/50 bg-plum-950">
          <Link href="/coach/provider-dashboard" className="font-serif font-bold text-xl text-white tracking-tight flex items-center gap-2">
            Coach <span className="text-plum-400 font-sans font-semibold text-sm bg-plum-950/50 px-2 py-1 rounded-lg">Portal</span>
          </Link>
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
          <PortalAccountCard />
          <Link href="/coach/provider-dashboard/settings" className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-plum-200 hover:bg-plum-950/50 transition-colors">
            <Settings className="w-4 h-4 text-plum-400" />
            Settings
          </Link>
          <button type="button" onClick={() => signOut({ callbackUrl: '/' })} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-plum-200 hover:bg-rose-500/10 hover:text-rose-400 transition-colors">
            <LogOut className="w-4 h-4 text-plum-400" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden">
        {/* Top bar: the portal name on mobile, the notification bell everywhere (Slice 25b). */}
        <header className="h-16 md:h-14 shrink-0 bg-white border-b border-slate-200 flex items-center justify-between md:justify-end px-6 md:px-8">
           <Link href="/coach/provider-dashboard" className="font-serif font-bold text-xl text-slate-900 md:hidden">
            Coach Portal
          </Link>
          <NotificationBell centerHref="/coach/provider-dashboard/notifications" />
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
