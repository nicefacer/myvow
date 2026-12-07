import { coachSiteUrl, chatrestoreSiteHref, chatrestoreSiteUrl } from '@/lib/site-urls'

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
  /**
   * True for a destination that is not ours. Rendered as a plain anchor that
   * opens in a new tab with `rel="noopener noreferrer"`, rather than as a
   * client-side link. Absolute hrefs to our own product subdomains are not
   * external in this sense -- they are the same product on another host.
   */
  external?: boolean
}

/**
 * Every published policy, plus the contact form.
 *
 * Three addresses were folded into others: /site-terms into the Terms as
 * section 18, the /legal hub into sections 19 and 20, and the Notice of
 * Privacy Practices into the Privacy Policy as its annexe. All three
 * redirect, none appears below any more, and all three stay in
 * `SHARED_PATHS` so the redirect resolves on the product subdomains instead
 * of 404ing there. They are listed in `RETIRED_LEGAL_PATHS`.
 *
 * Contact Us is not a policy and was in this group before any of that work.
 * It stays, because removing it would quietly cost the footer a navigation
 * link nobody asked to lose.
 *
 * This is the one list. The main footer, the Matrimony+ footer and the
 * ChatRestore footer all render it, and `SHARED_PATHS` in src/middleware.ts
 * carries each path so a product subdomain serves the policy itself rather
 * than rewriting it into its own tree. A policy added here without a
 * SHARED_PATHS entry is a footer link that 404s on two of the three hosts,
 * which is what `__tests__/legal-footer-links.test.ts` exists to catch.
 */
export const LEGAL_LINKS: readonly FooterLink[] = [
  { href: '/terms', label: 'Terms & Conditions' },
  { href: '/consumer-terms', label: 'Terms of Service: Consumer' },
  { href: '/commercial-terms', label: 'Terms of Service: Commercial' },
  { href: '/k12-terms', label: 'Terms of Service: US K-12' },
  { href: '/k12-dpa', label: 'Data Processing Agreement: US K-12' },
  { href: '/license', label: 'License' },
  { href: '/usage-policy', label: 'Usage Policy' },
  { href: '/responsible-ai', label: 'Responsible AI Policy' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/cookie-preferences', label: 'Cookie Preferences' },
  { href: '/refund', label: 'Refund Policy' },
  { href: '/responsible-disclosure', label: 'Responsible Disclosure Policy' },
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
    { href: '/help', label: 'Help Center' },
    { href: '/shop', label: 'Shop' },
    // The assistant lives on its own subdomain, so this is absolute rather
    // than a relative path -- the same shape as the coach link above.
    { href: chatrestoreSiteUrl(), label: 'About ChatRestore' },
    { href: chatrestoreSiteHref('/use-cases'), label: 'ChatRestore Use Cases' },
    { href: '/chatrestore-funding', label: 'ChatRestore Funding' },
    { href: '/groups/directory', label: 'Group Directory' },
    // Google's preferred-sources setting for MyVow. Off-site and not ours, so
    // it is marked external: the footers render those as a plain anchor with
    // rel="noopener noreferrer" and a new tab, rather than as an in-app link
    // that silently navigates a reader off the product.
    {
      href: 'https://www.google.com/preferences/source?q=myvow',
      label: 'Follow MyVow in Google Search',
      external: true,
    },
  ],
  legal: LEGAL_LINKS,
}
