import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { prisma } from '@/lib/prisma'
import { companyUrl } from '@/lib/company'
import { JsonLd } from '@/components/seo/JsonLd'
import { breadcrumbJsonLd, jsonLdGraph, organizationRef, pageMetadata } from '@/lib/seo'

/**
 * Head and structured data for one product page.
 *
 * This layout exists because the page it wraps is a client component that
 * fetches the product in the browser. A crawler that does not run scripts --
 * which includes several of the answer-engine fetchers this site wants to be
 * cited by -- sees a loading skeleton and nothing else: no product name, no
 * price, no description. Rewriting the page as a server component is the real
 * fix and is a larger change than an SEO pass should make; what this layout
 * does is put the facts a crawler needs into server-rendered markup, where
 * they are readable with JavaScript switched off.
 *
 * So the title, the description, the canonical URL and the Product node below
 * are all rendered on the server, from the database, for the same slug the
 * client is about to fetch.
 *
 * The Product node is what earns a price and an availability line in a search
 * result. `offers` is only emitted when the product is genuinely purchasable
 * and priced -- a schema block claiming a price the shop will not honour is a
 * manual action waiting to happen, not an optimisation.
 */

type Params = { params: Promise<{ slug: string }> }

/** The one database read both this layout's metadata and its JSON-LD use. */
async function loadProduct(slug: string) {
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) return null

  return prisma.product
    .findUnique({
      where: { slug },
      select: {
        name: true,
        slug: true,
        description: true,
        longDescription: true,
        category: true,
        price: true,
        salePrice: true,
        currency: true,
        inventory: true,
        isPhysical: true,
        images: true,
        sku: true,
        status: true,
      },
    })
    .catch(() => null)
}

/** `images` is a JSON-encoded array of URLs in this column. */
function firstImage(images: string | null): string | undefined {
  if (!images) return undefined
  try {
    const parsed = JSON.parse(images)
    return Array.isArray(parsed) && typeof parsed[0] === 'string' ? parsed[0] : undefined
  } catch {
    return undefined
  }
}

function allImages(images: string | null): string[] {
  if (!images) return []
  try {
    const parsed = JSON.parse(images)
    return Array.isArray(parsed) ? parsed.filter((i): i is string => typeof i === 'string') : []
  } catch {
    return []
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const product = await loadProduct(slug)

  // An unknown slug renders the page's own "Product Not Found" branch. Telling
  // a crawler not to index that is better than letting a soft 404 accumulate.
  if (!product) {
    return { title: 'Product not found · MyVow', robots: { index: false, follow: true } }
  }

  // A draft or archived product has a page but should not be in the index.
  const indexable = product.status === 'PUBLISHED' || product.status === 'OUT_OF_STOCK'

  return pageMetadata({
    title: product.name,
    description: (product.description ?? '').slice(0, 300),
    path: `/shop/${product.slug}`,
    keywords: product.category ? [product.category] : undefined,
    image: firstImage(product.images),
    noindex: !indexable,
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
    loadProduct(slug),
    headers().then((h) => h.get('x-nonce') ?? undefined),
  ])

  if (!product) return <>{children}</>

  const url = companyUrl(`/shop/${product.slug}`)
  const price = Number(product.salePrice ?? product.price)
  const inStock = !product.isPhysical || product.inventory > 0
  const priced = Number.isFinite(price) && price > 0

  const node: Record<string, unknown> = {
    '@type': 'Product',
    '@id': `${url}#product`,
    name: product.name,
    description: product.longDescription ?? product.description,
    url,
    category: product.category || undefined,
    sku: product.sku ?? undefined,
    image: allImages(product.images).map((src) =>
      src.startsWith('http') ? src : companyUrl(src),
    ),
    brand: { '@type': 'Brand', name: 'MyVow' },
  }

  if (priced) {
    node.offers = {
      '@type': 'Offer',
      url,
      price: price.toFixed(2),
      priceCurrency: product.currency || 'USD',
      availability: inStock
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
