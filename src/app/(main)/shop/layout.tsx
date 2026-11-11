import { pageMetadata } from '@/lib/seo'

/**
 * Metadata for /shop.
 *
 * It lives in a layout because /shop is a client component -- the category
 * filter and the pagination are stateful -- and a client component cannot
 * export metadata. Without this the shop inherited the site-wide title and
 * description from the (main) layout, so it competed with the homepage for
 * the same terms and told a searcher nothing about what is for sale.
 *
 * The product pages under /shop/[slug] override this through their own
 * generateMetadata; /shop/cart and /shop/confirmation are disallowed in
 * robots.ts, which is the right tool for a page with no search intent.
 */
export const metadata = pageMetadata({
  title: 'Shop — Books, Devotionals and Resources for Marriage',
  description:
    'Books, devotionals, study guides and digital resources for couples rebuilding their marriage. Proceeds support MyVow’s restoration programs.',
  path: '/shop',
  keywords: [
    'christian marriage books',
    'marriage devotional',
    'marriage study guide',
    'christian couples resources',
  ],
})

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
