'use client'

import Link from 'next/link'
import { CreditCard, LogOut, Settings, ShieldCheck } from 'lucide-react'
import { PLAN_LABEL, type Plan } from '@/lib/plans'
import { mainSiteHref } from '@/lib/site-urls'

/**
 * The foot of the workspace sidebar: who you are, what you are on, and the
 * four places you can go from there.
 *
 * Extracted because it now exists in two sidebars -- the chat's
 * (src/components/ai/Workspace.tsx) and the one every other workspace page
 * wears (src/components/ai/WorkspaceShell.tsx) -- and adding Settings and
 * Upgrade to both by hand is how they start to drift. A member who opens
 * Settings from the chat and from Collections should not be offered a
 * different menu.
 *
 * Plain ASCII only, like the rest of this repository.
 */

/** Roles that are shown the way back to the admin back office. */
const REPORTING_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

export interface WorkspaceAccountUser {
  firstName: string
  lastName: string
  /** FREE / STANDER / MIRACLE, as resolved for this member. */
  tier: string
  role: string
}

export function WorkspaceAccountMenu({
  user,
  active,
}: {
  user: WorkspaceAccountUser
  /** 'settings' or 'upgrade' when one of those pages is the one being shown. */
  active?: string
}) {
  const initials = `${user.firstName.charAt(0)}${user.lastName.charAt(0)}`.toUpperCase() || 'CR'
  const reports = REPORTING_ROLES.includes(user.role)
  // PLAN_LABEL gives the product's own name for the tier ("Covenant Stander")
  // rather than the enum, and falls back to the raw value for anything it does
  // not know, so an unexpected tier reads as itself instead of as "undefined".
  const planLabel = PLAN_LABEL[user.tier as Plan] ?? user.tier
  const paid = user.tier !== 'FREE'

  const row = 'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[#b4b4b4] hover:bg-[#2f2f2f]'
  const rowFor = (key: string) =>
    active === key ? `${row} bg-[#2f2f2f] text-white` : row

  return (
    <div className="border-t border-white/10 p-2.5">
      <div className="flex items-center gap-2.5 rounded-lg px-2.5 py-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mv-rose text-xs font-semibold text-plum-950">
          {initials}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-[#ececec]">
            {user.firstName} {user.lastName}
          </span>
          <span className="block truncate text-xs text-[#8f8f8f]">{planLabel}</span>
        </span>
      </div>

      {/* Only offered to someone who is not already on the top tier. A member
          paying for Miracle Mirror does not need a permanent invitation to
          upgrade to it. */}
      {user.tier !== 'MIRACLE' && (
        <Link
          href="/app/upgrade"
          aria-current={active === 'upgrade' ? 'page' : undefined}
          className={rowFor('upgrade')}
        >
          <CreditCard className="h-4 w-4" />
          {paid ? 'Change plan' : 'Upgrade'}
        </Link>
      )}

      <Link
        href="/app/settings"
        aria-current={active === 'settings' ? 'page' : undefined}
        className={rowFor('settings')}
      >
        <Settings className="h-4 w-4" /> Settings
      </Link>

      {/* ChatRestore reports to the admin back office, and the back office is
          on the main site: /admin is in MAIN_ONLY_PREFIXES, so this host
          forwards it rather than serving it. An absolute href goes straight
          there instead of relying on that forward, and the link is shown only
          to the roles the admin pages admit, so nobody is offered a door that
          answers 403. */}
      {reports && (
        <a href={mainSiteHref('/admin/chatrestore-cases')} className={row}>
          <ShieldCheck className="h-4 w-4" /> Admin back office
        </a>
      )}

      {/* NextAuth's sign-out endpoint is an API route, not a page, so it needs
          a real navigation -- <Link> would client-route and never hit it. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/api/auth/signout" className={row}>
        <LogOut className="h-4 w-4" /> Sign out
      </a>
    </div>
  )
}
