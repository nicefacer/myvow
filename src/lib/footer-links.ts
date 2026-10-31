import { coachSiteUrl, chatrestoreSiteUrl } from '@/lib/site-urls'

/**
 * The main site's footer navigation. Shared by the main footer, the
 * Matrimony+ footer on coach.<host> and the ChatRestore footer on
 * chatrestore.<host>, which render these same columns.
 *
 * Paths are main-site relative; a footer served on a product subdomain must
 * make them absolute with mainSiteHref, because that subdomain's middleware
 * rewrites unknown paths into its own tree.
 */
export interface FooterLink {
  href: string
  label: string
}

/**
 * Every published policy, in the order a reader meets them: the hub first,
 * then the agreements, then privacy, then the AI policy, then how to complain.
 *
 * This is the one list. The main footer, the Matrimony+ footer and the
 * ChatRestore footer all render it, and `SHARED_PATHS` in src/middleware.ts
 * carries each path so a product subdomain serves the policy itself rather
 * than rewriting it into its own tree. A policy added here without a
 * SHARED_PATHS entry is a footer link that 404s on two of the three hosts,
 * which is what `__tests__/legal-footer-links.test.ts` exists to catch.
 */
export const LEGAL_LINKS: readonly FooterLink[] = [
  { href: '/legal', label: 'Legal' },
  { href: '/site-terms', label: 'Site Terms' },
  { href: '/terms', label: 'Terms & Conditions' },
  { href: '/license', label: 'License' },
  { href: '/responsible-ai', label: 'Responsible AI Policy' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/cookie-preferences', label: 'Cookie Preferences' },
  { href: '/npp', label: 'Notice of Privacy Practices' },
  { href: '/refund', label: 'Refund Policy' },
  { href: '/contact', label: 'Contact Us' },
]

export const FOOTER_LINKS: Readonly<
  Record<'ministry' | 'resources' | 'legal', readonly FooterLink[]>
> = {
  ministry: [
    { href: '/about', label: 'About Us' },
    { href: '/statement-of-faith', label: 'Statement of Faith' },
    { href: '/programs', label: 'Our Programs' },
    { href: '/events', label: 'Events' },
    { href: '/blog', label: 'Blog' },
    { href: '/ambassador', label: 'Ambassadors' },
    { href: coachSiteUrl(), label: 'Find Marriage Coach' },
  ],
  resources: [
    { href: '/shop', label: 'Shop' },
    // The assistant lives on its own subdomain, so this is absolute rather
    // than a relative path -- the same shape as the coach link above.
    { href: chatrestoreSiteUrl(), label: 'About ChatRestore' },
    { href: '/chatrestore-funding', label: 'ChatRestore Funding' },
    { href: '/groups/directory', label: 'Group Directory' },
  ],
  legal: LEGAL_LINKS,
}
