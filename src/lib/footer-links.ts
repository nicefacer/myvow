import { coachSiteUrl, chatrestoreSiteUrl } from '@/lib/site-urls'

/**
 * The main site's footer navigation. Shared by the main footer and the
 * Matrimony+ footer on coach.<host>, which renders these same columns.
 *
 * Paths are main-site relative; a footer served on a product subdomain must
 * make them absolute with mainSiteHref, because that subdomain's middleware
 * rewrites unknown paths into its own tree.
 */
export interface FooterLink {
  href: string
  label: string
}

export const FOOTER_LINKS: Readonly<Record<'ministry' | 'resources' | 'legal', FooterLink[]>> = {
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
  legal: [
    { href: '/npp', label: 'Notice of Privacy Practices' },
    { href: '/privacy', label: 'Privacy Policy' },
    { href: '/terms', label: 'Terms & Conditions' },
    { href: '/refund', label: 'Refund Policy' },
    { href: '/contact', label: 'Contact Us' },
  ],
}
