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
 * The six published policies, plus the contact form.
 *
 * It was ten for a day. /site-terms folded into the Terms as section 18,
 * the /legal hub into sections 19 and 20, and the Notice of Privacy Practices
 * into the Privacy Policy as its annexe. All three old addresses redirect, and
 * all three stay in `SHARED_PATHS` so the redirect resolves on the product
 * subdomains instead of 404ing there.
 *
 * Contact Us is not a policy and was in this group before any of this work. It
 * stays because removing it would quietly cost the footer a navigation link
 * nobody asked to lose.
 *
 * This is the one list. The main footer, the Matrimony+ footer and the
 * ChatRestore footer all render it, and `SHARED_PATHS` in src/middleware.ts
 * carries each path. A policy added here without a SHARED_PATHS entry is a
 * footer link that 404s on two of the three hosts, which is what
 * `__tests__/legal-footer-links.test.ts` exists to catch.
 */
export const LEGAL_LINKS: readonly FooterLink[] = [
  { href: '/terms', label: 'Terms & Conditions' },
  { href: '/license', label: 'License' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/cookie-preferences', label: 'Cookie Preferences' },
  { href: '/refund', label: 'Refund Policy' },
  { href: '/responsible-ai', label: 'Responsible AI Policy' },
  { href: '/contact', label: 'Contact Us' },
]

/**
 * Addresses that were published and are now folded into another document.
 *
 * Listed so the middleware and the tests can both see them: each one has a
 * page that redirects, each one must stay served as-is on every host, and none
 * of them belongs in the footer any more.
 */
export const RETIRED_LEGAL_PATHS: readonly string[] = ['/site-terms', '/legal', '/npp']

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
