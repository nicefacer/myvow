'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession, signOut } from 'next-auth/react'
import { Settings, LogOut, Sparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface PortalNavItem {
  name: string
  href: string
  icon: LucideIcon
  /** Shows a small "Soon" pill next to the label for not-yet-launched features. */
  soon?: boolean
}

export interface PortalNavSection {
  /** Uppercase group heading. Omit for the first, unlabelled group. */
  label?: string
  items: PortalNavItem[]
}

interface PortalShellProps {
  /** Word before the "Portal" pill, e.g. "Member", "Ambassador", "Staff". */
  portalName: string
  /** The Overview href — active only on an exact path match. */
  homeHref: string
  settingsHref: string
  sections: PortalNavSection[]
  /** Sub-line under the profile name, e.g. "Member", "Ambassador". */
  roleLabel: string
  /** Pinned at the bottom of the sidebar, visually distinct (rose accent). */
  upgradeHref: string
  children: React.ReactNode
}

/**
 * Is this nav item the current page?
 *
 * Overview links (href === homeHref) match only exactly, because homeHref is a
 * prefix of every other route in the portal and would otherwise light up
 * everywhere. Every other item also matches its sub-routes, so a detail page
 * keeps its section highlighted.
 */
function isActive(pathname: string, href: string, homeHref: string): boolean {
  if (href === homeHref) return pathname === href
  return pathname === href || pathname.startsWith(`${href}/`)
}

function initials(name: string | null | undefined): string {
  if (!name) return 'MV'
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'MV'
}

export function PortalShell({
  portalName,
  homeHref,
  settingsHref,
  sections,
  roleLabel,
  upgradeHref,
  children,
}: PortalShellProps) {
  const pathname = usePathname()
  const { data: session } = useSession()
  const user = session?.user as { name?: string | null; image?: string | null } | undefined
  const displayName = user?.name?.trim() || 'Your account'

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden font-sans">
      {/* Sidebar */}
      <aside className="w-64 bg-plum-950 text-slate-300 flex-col hidden md:flex">
        <div className="h-16 flex items-center px-6 border-b border-plum-900/50 shrink-0">
          <Link
            href={homeHref}
            className="font-serif font-bold text-xl text-white tracking-tight flex items-center gap-2"
          >
            {portalName}{' '}
            <span className="text-plum-400 font-sans font-semibold text-sm bg-plum-900/50 px-2 py-1 rounded-lg">
              Portal
            </span>
          </Link>
        </div>

        <div className="flex-1 overflow-y-auto py-6 px-4 space-y-1">
          {sections.map((section, sectionIndex) => (
            <div key={section.label ?? `section-${sectionIndex}`}>
              <div className={`${sectionIndex === 0 ? 'mb-4' : 'mt-8 mb-4'} px-3`}>
                <p className="text-xs font-semibold text-plum-400 uppercase tracking-wider">
                  {section.label ?? 'Menu'}
                </p>
              </div>
              {section.items.map((item) => {
                const active = isActive(pathname, item.href, homeHref)
                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-plum-800 text-white shadow-sm'
                        : 'text-plum-200 hover:bg-plum-900/50 hover:text-white'
                    }`}
                  >
                    <item.icon
                      className={`w-5 h-5 ${active ? 'text-white' : 'text-plum-400'}`}
                    />
                    <span className="flex-1">{item.name}</span>
                    {item.soon && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-plum-300 bg-plum-900/60 px-1.5 py-0.5 rounded-full">
                        Soon
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          ))}
        </div>

        <div className="p-4 border-t border-plum-900/50 space-y-2 shrink-0">
          <Link
            href={upgradeHref}
            className="flex items-center gap-3 px-3 py-2.5 mb-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 shadow-sm transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            Upgrade
          </Link>
          <div className="flex items-center gap-3 px-3 py-3 mb-2 bg-plum-900/30 rounded-xl border border-plum-900/50">
            <div className="w-9 h-9 rounded-full bg-plum-700 overflow-hidden shrink-0 flex items-center justify-center">
              {user?.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.image} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="text-xs font-bold text-white">{initials(user?.name)}</span>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">{displayName}</p>
              <p className="text-xs text-plum-400 truncate">{roleLabel}</p>
            </div>
          </div>
          <Link
            href={settingsHref}
            className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-plum-200 hover:bg-plum-900/50 hover:text-white transition-colors"
          >
            <Settings className="w-4 h-4 text-plum-400" />
            Settings
          </Link>
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: '/' })}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-plum-200 hover:bg-rose-500/10 hover:text-rose-400 transition-colors"
          >
            <LogOut className="w-4 h-4 text-plum-400" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden">
        {/* Mobile header */}
        <header className="h-16 bg-white border-b border-slate-200 flex items-center px-6 md:hidden shrink-0">
          <Link href={homeHref} className="font-serif font-bold text-xl text-slate-900">
            {portalName} Portal
          </Link>
        </header>

        <div className="flex-1 overflow-y-auto bg-slate-50 p-6 md:p-8">
          <div className="max-w-6xl mx-auto">{children}</div>
        </div>
      </main>
    </div>
  )
}
