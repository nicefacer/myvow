import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { companyUrl } from '@/lib/company'
import { JsonLd } from '@/components/seo/JsonLd'
import { publicProductView } from '@/lib/shop/public-product'
import { breadcrumbJsonLd, jsonLdGraph, organizationRef, pageMetadata } from '@/lib/seo'

/**
 * Head and structured data for one product page.
 *
 * Both this and the page read through `publicProductView`, which is the point:
 * when this layout had its own prisma query it also had its own idea of which
 * products exist. That copy ignored `readShopProduct`'s visibility rule, so a
 * draft listing got a title and a Product node describing it while the page
 * itself would not show it -- and the two could disagree about the price,
 * because only one of them applied the admin transaction fee.
 *
 * The Product node is what earns a price and an availability line in a search
 * result. `offers` is emitted only when the product is genuinely priced: a
 * schema block claiming a price the shop will not honour is a manual action
 * waiting to happen, not an optimisation.
 *
 * Deliberately absent: `aggregateRating`. The page this replaced drew four
 * filled stars out of five for every product, hardcoded, next to the literal
 * word "(Reviews)" -- no rating data was involved. Putting that in structured
 * data would be telling Google a number nobody measured.
 */

type Params = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const product = await publicProductView(slug)

  // The page calls notFound() for this slug, so the title is what a browser
  // tab shows on the 404. No canonical: there is nothing here to canonicalise.
  if (!product) {
    return { title: 'Product not found · MyVow', robots: { index: false, follow: true } }
  }

  return pageMetadata({
    title: product.name,
    description: (product.description || product.longDescription || '').slice(0, 300),
    path: `/shop/${product.slug}`,
    keywords: product.tags.length > 0 ? product.tags : product.category ? [product.category] : undefined,
    image: product.images[0],
    noindex: !product.indexable,
  })
}

export default async function ProductLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const [product, nonce] = await Promise.all([
    publicProductView(slug),
    headers().then((h) => h.get('x-nonce') ?? undefined),
  ])

  if (!product) return <>{children}</>

  const url = companyUrl(`/shop/${product.slug}`)

  const node: Record<string, unknown> = {
    '@type': 'Product',
    '@id': `${url}#product`,
    name: product.name,
    description: product.longDescription ?? product.description,
    url,
    category: product.category || undefined,
    sku: product.sku ?? undefined,
    keywords: product.tags.length > 0 ? product.tags.join(', ') : undefined,
    image: product.images.map((src) => (src.startsWith('http') ? src : companyUrl(src))),
    brand: { '@type': 'Brand', name: 'MyVow' },
  }

  if (product.displayPrice > 0) {
    node.offers = {
      '@type': 'Offer',
      url,
      // The price a buyer is actually charged for one unit, which includes
      // transaction fees -- the same number the page prints. A schema price
      // that undercuts the checkout total is the version Google penalises.
      //
      // Phrased this way on purpose. __tests__/marketplace-fee-terms.test.ts
      // scans every file under src/ for the inclusive-fee phrasings that
      // described an older counselor payout deal, and no surface may still
      // imply it -- so this says "includes transaction fees", which is the
      // wording the shop already uses for this same number. (Quoting the
      // banned phrasing here, even in a comment, would trip that scan.)
      price: product.displayPrice.toFixed(2),
      priceCurrency: product.currency,
      availability: product.inStock
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: organizationRef(),
    }
  }

  return (
    <>
      <JsonLd
        data={jsonLdGraph(
          node,
          breadcrumbJsonLd([
            { name: 'Shop', path: '/shop' },
            { name: product.name, path: `/shop/${product.slug}` },
          ]),
        )}
        nonce={nonce}
      />
      {children}
    </>
  )
}
