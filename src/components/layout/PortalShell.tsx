'use client'

import Link from 'next/link'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useSession, signOut } from 'next-auth/react'
import { Settings, LogOut, Sparkles, Menu, X, Crown } from 'lucide-react'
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
  /** Shown as a prominent call-to-action at the top of the sidebar and in the mobile header. */
  upgradeHref: string
  /**
   * This dashboard's notification centre. When set, the notification bell is
   * shown in the desktop top bar and the mobile header (Slice 25b).
   */
  notificationsHref?: string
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
  notificationsHref,
  children,
}: PortalShellProps) {
  const pathname = usePathname()
  const { data: session } = useSession()
  const user = session?.user as { name?: string | null; image?: string | null } | undefined
  const displayName = user?.name?.trim() || 'Your account'
  const [menuOpen, setMenuOpen] = useState(false)

  // Close the mobile menu on navigation and on Escape.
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
    // h-dvh, not h-screen: 100vh on mobile Safari/Chrome includes the address bar,
    // which pushed the bottom of every dashboard page under the browser chrome.
    <div className="flex h-dvh bg-slate-50 overflow-hidden font-sans">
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

        <div className="px-4 pt-5 shrink-0">
          <UpgradeCard href={upgradeHref} />
        </div>

        <nav aria-label={`${portalName} navigation`} className="flex-1 overflow-y-auto py-6 px-4 space-y-1">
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
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-plum-800 text-white shadow-sm'
                        : 'text-plum-200 hover:bg-plum-900/50 hover:text-white'
                    }`}
                  >
                    <item.icon
                      aria-hidden="true"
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
        </nav>

        <div className="p-4 border-t border-plum-900/50 space-y-2 shrink-0">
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
            <Settings className="w-4 h-4 text-plum-400" aria-hidden="true" />
            Settings
          </Link>
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: '/' })}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-plum-200 hover:bg-rose-500/10 hover:text-rose-400 transition-colors"
          >
            <LogOut className="w-4 h-4 text-plum-400" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex-1 min-w-0 flex flex-col h-dvh overflow-hidden">
        {/* Mobile header */}
        <header className="h-16 bg-white border-b border-slate-200 flex items-center gap-2 px-3 sm:gap-3 sm:px-4 md:hidden shrink-0 pt-[env(safe-area-inset-top)] box-content">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-controls="portal-mobile-nav"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            className="p-2.5 -ml-1 rounded-lg text-slate-700 hover:bg-slate-100"
          >
            {menuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </button>
          <Link href={homeHref} className="flex-1 min-w-0 font-serif font-bold text-lg text-slate-900 truncate">
            {portalName} Portal
          </Link>
          {notificationsHref && <NotificationBell centerHref={notificationsHref} />}
          <Link
            href={upgradeHref}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-600 to-amber-500 px-3 py-2.5 text-sm font-bold text-white shadow-md min-[400px]:px-4"
          >
            <Crown className="w-4 h-4" aria-hidden="true" />
            {/* Icon-only on the narrowest phones so the portal name isn't squeezed out. */}
            <span className="sr-only min-[400px]:not-sr-only">Upgrade</span>
          </Link>
        </header>
        {menuOpen && (
          <nav id="portal-mobile-nav" aria-label={`${portalName} menu`} className="md:hidden border-b border-slate-200 bg-white px-4 py-3 max-h-[70dvh] overflow-y-auto overscroll-contain">
            {sections.map((section, i) => (
              <div key={section.label ?? `m-section-${i}`} className={i > 0 ? 'mt-4' : ''}>
                {section.label && (
                  <p className="px-2 mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{section.label}</p>
                )}
                {section.items.map((item) => {
                  const active = isActive(pathname, item.href, homeHref)
                  return (
                    <Link
                      key={item.name}
                      href={item.href}
                      onClick={() => setMenuOpen(false)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-[44px] items-center gap-3 px-2 py-2.5 rounded-lg text-sm font-medium ${
                        active ? 'bg-mv-mist text-mv-plum' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <item.icon className="w-4 h-4" aria-hidden="true" />
                      <span className="flex-1">{item.name}</span>
                      {item.soon && (
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-mv-plum bg-mv-mist px-1.5 py-0.5 rounded-full">
                          Soon
                        </span>
                      )}
                    </Link>
                  )
                })}
              </div>
            ))}
            <div className="mt-4 border-t border-slate-100 pt-3 flex gap-2">
              <Link href={settingsHref} onClick={() => setMenuOpen(false)} className="flex-1 text-center rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-700">
                Settings
              </Link>
              <button type="button" onClick={() => signOut({ callbackUrl: '/' })} className="flex-1 rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-700">
                Sign out
              </button>
            </div>
          </nav>
        )}

        {notificationsHref && (
          <div className="hidden md:flex h-14 shrink-0 items-center justify-end border-b border-slate-200 bg-white px-8">
            <NotificationBell centerHref={notificationsHref} />
          </div>
        )}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto overscroll-contain bg-slate-50 p-4 sm:p-6 md:p-8 pb-[max(1rem,env(safe-area-inset-bottom))] focus:outline-none">
          <div className="max-w-6xl mx-auto min-w-0">{children}</div>
        </main>
      </div>
    </div>
  )
}

/** The sidebar's upgrade call-to-action: the first thing under the logo. */
function UpgradeCard({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="group block rounded-2xl bg-gradient-to-br from-rose-600 via-rose-500 to-amber-500 p-4 text-white shadow-lg ring-1 ring-white/10 transition hover:shadow-xl hover:brightness-110"
    >
      <span className="flex items-center gap-2 text-base font-bold">
        <Crown className="w-5 h-5" aria-hidden="true" />
        Upgrade your plan
      </span>
      <span className="mt-1 block text-xs text-white/85">Unlock groups, AI tools and more support.</span>
      <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-bold text-rose-600 group-hover:bg-rose-50">
        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
        See plans
      </span>
    </Link>
  )
}
