import { ReactNode } from 'react'
import Link from 'next/link'
import { AuthProvider } from '@/components/auth-provider'
import { Toaster } from '@/components/ui/toaster'
import '../../globals.css'
import {
  LayoutDashboard,
  ShoppingBag,
  FileText,
  CalendarDays,
  Target,
  Settings,
  Users,
  BookMarked,
  MessagesSquare,
  Sparkles,
} from 'lucide-react'
import { RoleSwitcher } from '@/components/layout/RoleSwitcher'


const SIDEBAR_ITEMS = [
  { name: 'Overview', href: '/ambassador/dashboard', icon: LayoutDashboard },
  { name: 'ChatRestore', href: '/ambassador/dashboard/chatrestore', icon: Sparkles },
  { name: 'Journal', href: '/ambassador/dashboard/journal', icon: BookMarked },
  { name: 'Community', href: '/ambassador/dashboard/community', icon: MessagesSquare },
  { name: 'Shop / Merch', href: '/ambassador/dashboard/shop', icon: ShoppingBag },
  { name: 'Blog Drafts', href: '/ambassador/dashboard/blog', icon: FileText },
  { name: 'Host Events', href: '/ambassador/dashboard/events', icon: CalendarDays },
  { name: 'Programs', href: '/ambassador/dashboard/programs', icon: Target },
  { name: 'Referrals', href: '/ambassador/dashboard/referrals', icon: Users },
  { name: 'Settings', href: '/ambassador/dashboard/settings', icon: Settings },
]

export default function AmbassadorDashboardLayout({
  children,
}: {
  children: ReactNode
}) {
  return (
    <AuthProvider>
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar */}
      <aside className="w-64 bg-slate-900 text-slate-300 flex-shrink-0 flex flex-col h-screen sticky top-0 border-r border-slate-800">
        <div className="p-4 border-b border-slate-800">
          <RoleSwitcher />
        </div>

        <nav className="flex-1 overflow-y-auto p-4 space-y-1">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <Link
                key={item.name}
                href={item.href}
                className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <Icon className="w-5 h-5 opacity-70" />
                {item.name}
              </Link>
            )
          })}
        </nav>
        
        <div className="p-4 border-t border-slate-800">
          <Link href="/" className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition-colors">
            Back to Site
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto">
        <div className="p-8">{children}</div>
      </main>
    </div>
    <Toaster />
    </AuthProvider>
  )
}
