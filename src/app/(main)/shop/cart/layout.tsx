import { noindexMetadata } from '@/lib/seo'

/**
 * The cart is noindex, and in a layout because the cart page is a client
 * component.
 *
 * Its contents are per-visitor and it has no search intent: nobody looks for
 * someone else's basket. Left indexable it inherited the site-wide title from
 * the (main) layout, which is how a cart ends up competing with the homepage
 * for the site's own brand term.
 */
export const metadata = noindexMetadata('Your cart')

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
