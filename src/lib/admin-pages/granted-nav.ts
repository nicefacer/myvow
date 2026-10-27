import { grantedPageKeys } from '@/lib/admin-pages/grants'
import { ADMIN_PAGES } from '@/lib/admin-pages/registry'

/**
 * One admin page a person has been given, as a portal sidebar needs it.
 *
 * `icon` is a lucide export NAME. Server code builds these and hands them to a
 * client component, and a component is a function: it does not serialise, so
 * passing one would fail at runtime while typechecking fine. The client side
 * (components/layout/granted-admin-section.tsx) turns the name into the icon.
 */
export interface GrantedPageView {
  key: string
  href: string
  label: string
  icon: string
}

/**
 * The admin pages to show `viewer` in their own portal sidebar.
 *
 * Filtering ADMIN_PAGES, not the held keys, is what puts the rows in registry
 * order. A page only shows if its guard enforces the grant, it is offered to the
 * viewer's role, and the account is active: a grant row can exist for a page the
 * guard will refuse, and a link that lands on /unauthorized is the dead link this
 * section replaced. Grant rows outlive an account's standing, so a suspended or
 * banned holder would otherwise keep every row and be bounced on each click.
 * `grantEnforced` rather than `wired`: a row for a page that admits the portal
 * by role would suggest a restriction the page does not make.
 *
 * `status` is read by the layout in the query it already makes for the viewer,
 * so this adds no lookup. A viewer without one is treated as not active.
 *
 * Server-only by nature (it reads the database); it lives outside the
 * 'use client' sidebar module because a server component cannot call a function
 * exported from one.
 */
export async function grantedNavFor(viewer: {
  id: string
  role: string
  status?: string
}): Promise<GrantedPageView[]> {
  if (viewer.status !== 'ACTIVE') return []
  const held = new Set(await grantedPageKeys(viewer.id))
  return ADMIN_PAGES.filter(
    (p) => held.has(p.key) && p.grantEnforced && (p.portals as readonly string[]).includes(viewer.role)
  ).map(({ key, href, label, icon }) => ({ key, href, label, icon }))
}
