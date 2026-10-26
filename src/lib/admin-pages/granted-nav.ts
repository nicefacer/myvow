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
 * order. A page only shows if it is wired and offered to the viewer's role: a
 * grant row can exist for a page the guard will refuse, and a link that lands on
 * /unauthorized is the dead link this section replaced.
 *
 * Server-only by nature (it reads the database); it lives outside the
 * 'use client' sidebar module because a server component cannot call a function
 * exported from one.
 */
export async function grantedNavFor(viewer: { id: string; role: string }): Promise<GrantedPageView[]> {
  const held = new Set(await grantedPageKeys(viewer.id))
  return ADMIN_PAGES.filter(
    (p) => held.has(p.key) && p.wired && (p.portals as readonly string[]).includes(viewer.role)
  ).map(({ key, href, label, icon }) => ({ key, href, label, icon }))
}
