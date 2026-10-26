'use client'

import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Calendar,
  CalendarCheck,
  ClipboardCheck,
  HeartHandshake,
  Image,
  Mail,
  ShieldCheck,
  UserCheck,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { PortalNavSection } from '@/components/layout/PortalShell'

/**
 * One admin page a person has been given, as the sidebar needs it.
 *
 * `icon` is a lucide export NAME. The server layouts build these from the
 * registry and hand them to a client component, and a component is a function:
 * it does not serialise, so passing one would fail at runtime while typechecking
 * fine. The name is turned into the component here, on the client side.
 */
export interface GrantedPageView {
  key: string
  href: string
  label: string
  icon: string
}

/**
 * Listed by hand, not `import * as icons`, so the bundle carries these twelve
 * glyphs and not the whole icon set. The cost is that a new registry icon must be
 * added here too; granted-admin-section.test.tsx fails if one is missing.
 */
export const ADMIN_PAGE_ICONS: Record<string, LucideIcon> = {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Calendar,
  CalendarCheck,
  ClipboardCheck,
  HeartHandshake,
  Image,
  Mail,
  ShieldCheck,
  UserCheck,
  Wallet,
}

// An unrecognised name must cost a glyph, never the row: the page is granted
// and reachable, and a sidebar that throws takes the whole portal down with it.
const FALLBACK_ICON: LucideIcon = ShieldCheck

/**
 * The sidebar section for a person's granted pages, or null when they hold none.
 *
 * Null rather than an empty section: PortalShell prints a heading for every
 * section it is given, so an empty one would show "Administration" over nothing
 * to everyone who has never been assigned a page. Order is whatever the caller
 * passes, which the layouts take from the registry.
 */
export function grantedAdminSection(pages: GrantedPageView[]): PortalNavSection | null {
  if (pages.length === 0) return null
  return {
    label: 'Administration',
    items: pages.map((p) => ({
      name: p.label,
      href: p.href,
      icon: ADMIN_PAGE_ICONS[p.icon] ?? FALLBACK_ICON,
    })),
  }
}

/**
 * `sections` with the person's Administration section placed after the section
 * labelled `afterLabel`, or `sections` unchanged when they hold no pages.
 *
 * Each portal says where its own section goes; this only does the placing.
 */
export function withGrantedAdminSection(
  sections: PortalNavSection[],
  afterLabel: string,
  granted: GrantedPageView[]
): PortalNavSection[] {
  const admin = grantedAdminSection(granted)
  if (!admin) return sections
  const at = sections.findIndex((s) => s.label === afterLabel)
  // A renamed anchor appends rather than drops the section: a granted page that
  // is out of place is still reachable, one that vanished is not.
  const insertAt = at === -1 ? sections.length : at + 1
  return [...sections.slice(0, insertAt), admin, ...sections.slice(insertAt)]
}
