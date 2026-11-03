'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  CalendarClock,
  FolderOpen,
  Image as ImageIcon,
  Library,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { WORKSPACE_NAV, type WorkspaceIcon } from '@/lib/chatrestore/workspace'
import { mainSiteHref } from '@/lib/site-urls'

/**
 * The frame every workspace page other than the chat wears.
 *
 * It is the chat sidebar minus the thread list, and that omission is
 * deliberate rather than unfinished. A thread's title is generated from the
 * member's first message, so the list is content: the chat page can show it
 * because the crisis lock governs that page -- a panic or a safety lock closes
 * the conversation and the sidebar says only that chats are paused, naming
 * none. Repeating the list across six more pages would mean six more surfaces
 * that have to get that gate right, and the first one to miss it prints what
 * she has been asking about on a screen she opened to look at a folder. So
 * these pages carry one link back to the chats instead, and the list stays
 * where it is already protected.
 *
 * Plain ASCII only, like the rest of this repository.
 */

const ICONS: Record<WorkspaceIcon, typeof ImageIcon> = {
  ImageIcon,
  Library,
  FolderOpen,
  Plug,
  Wand2,
  CalendarClock,
}

/** Roles that are shown the way back to the admin back office. */
const REPORTING_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

export interface WorkspaceShellUser {
  firstName: string
  lastName: string
  tier: string
  role: string
}

export function WorkspaceShell({
  user,
  active,
  title,
  subtitle,
  children,
}: {
  user: WorkspaceShellUser
  /** The WORKSPACE_NAV key of the page being shown. */
  active: string
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const initials =
    `${user.firstName.charAt(0)}${user.lastName.charAt(0)}`.toUpperCase() || 'CR'
  const reports = REPORTING_ROLES.includes(user.role)

  return (
    <div className="flex h-full">
      {/* ------------------------------------------------------- Sidebar */}
      <aside
        className={`${
          sidebarOpen ? 'w-64' : 'w-0'
        } shrink-0 overflow-hidden bg-[#171717] transition-[width] duration-200`}
      >
        <div className="flex h-full w-64 flex-col">
          <div className="flex items-center gap-1 p-2.5">
            <button
              onClick={() => setSidebarOpen(false)}
              aria-label="Close sidebar"
              className="rounded-lg p-2 text-[#b4b4b4] hover:bg-[#2f2f2f]"
            >
              <PanelLeftClose className="h-5 w-5" />
            </button>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight text-white">
              Chat<span className="text-mv-rose">Restore</span>
            </span>
          </div>

          <Link
            href="/app"
            className="mx-2.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-sm font-medium text-[#ececec] hover:bg-[#2f2f2f]"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[#171717]">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            New chat
          </Link>

          <Link
            href="/app"
            className="mx-2.5 mt-0.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[#b4b4b4] hover:bg-[#2f2f2f]"
          >
            <span className="flex h-6 w-6 items-center justify-center">
              <ArrowLeft className="h-4 w-4" />
            </span>
            Back to chats
          </Link>

          <ul className="mt-3 space-y-0.5 px-2.5">
            {WORKSPACE_NAV.map((item) => {
              const Icon = ICONS[item.icon]
              const isActive = item.key === active
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm ${
                      isActive
                        ? 'bg-[#2f2f2f] text-white'
                        : 'text-[#ececec] hover:bg-[#2f2f2f]'
                    }`}
                  >
                    <span className="flex h-6 w-6 items-center justify-center">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {/* Still honest, just not a dead end any more: the page is
                        real and worth reading, and the pill says the model
                        behind it is not answering yet. */}
                    {item.status === 'preview' && (
                      <span className="shrink-0 rounded-full border border-white/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-[#8f8f8f]">
                        Soon
                      </span>
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>

          <div className="flex-1" />

          {/* Account */}
          <div className="border-t border-white/10 p-2.5">
            <div className="flex items-center gap-2.5 rounded-lg px-2.5 py-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mv-rose text-xs font-semibold text-plum-950">
                {initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-[#ececec]">
                  {user.firstName} {user.lastName}
                </span>
                <span className="block text-xs capitalize text-[#8f8f8f]">
                  {user.tier.toLowerCase()} plan
                </span>
              </span>
            </div>

            {/* ChatRestore reports to the admin back office, and the back
                office is on the main site -- /admin is in MAIN_ONLY_PREFIXES,
                so the subdomain forwards it rather than serving it. An
                absolute href goes straight there instead of relying on that
                forward, and the link is shown only to the roles the admin
                pages admit, so nobody is offered a door that answers 403. */}
            {reports && (
              <a
                href={mainSiteHref('/admin/chatrestore-cases')}
                className="mt-1 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[#b4b4b4] hover:bg-[#2f2f2f]"
              >
                <ShieldCheck className="h-4 w-4" /> Admin back office
              </a>
            )}

            {/* NextAuth's sign-out endpoint is an API route, not a page, so it
                needs a real navigation -- <Link> would client-route and never
                hit it. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/api/auth/signout"
              className="mt-1 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[#b4b4b4] hover:bg-[#2f2f2f]"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </a>
          </div>
        </div>
      </aside>

      {/* ---------------------------------------------------------- Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-white/5 px-3">
          {!sidebarOpen && (
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
              className="rounded-lg p-2 text-[#b4b4b4] hover:bg-[#2f2f2f]"
            >
              <PanelLeftOpen className="h-5 w-5" />
            </button>
          )}
          <h1 className="min-w-0 truncate text-sm font-medium text-[#ececec]">{title}</h1>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-4xl px-5 py-8 sm:px-8">
            {subtitle && (
              <p className="mb-8 max-w-2xl text-sm leading-relaxed text-[#b4b4b4]">{subtitle}</p>
            )}
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}
