import { ReactNode } from 'react'
import Link from 'next/link'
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
  Settings,
  Sparkles,
} from 'lucide-react'

const SIDEBAR_ITEMS = [
  { name: 'Overview', href: '/staff/dashboard', icon: LayoutDashboard },
  { name: 'ChatRestore', href: '/staff/dashboard/chatrestore', icon: Sparkles },
  { name: 'Journal', href: '/staff/dashboard/journal', icon: BookMarked },
  { name: 'Community', href: '/staff/dashboard/community', icon: MessagesSquare },
  { name: 'Beneficiaries', href: '/admin/beneficiaries', icon: Users },
  { name: 'Events', href: '/admin/events', icon: CalendarDays },
  { name: 'Programs', href: '/admin/reports', icon: ClipboardList },
  { name: 'My Payroll', href: '/admin/payroll', icon: Wallet },
  { name: 'Settings', href: '/staff/dashboard/settings', icon: Settings },
]

export default function StaffDashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="w-64 bg-slate-900 text-slate-300 flex-shrink-0 flex flex-col h-screen sticky top-0 border-r border-slate-800">
        <div className="h-16 flex items-center px-6 border-b border-slate-800">
          <Link href="/staff/dashboard" className="font-serif font-bold text-lg text-white">
            Staff <span className="text-mv-rose">Portal</span>
          </Link>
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
          <Link
            href="/"
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            Back to Site
          </Link>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto">
        <div className="p-8">{children}</div>
      </main>
    </div>
    <Toaster />
    </AuthProvider>
  )
}
