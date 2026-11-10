import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Truck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { formatCurrency } from '@/lib/utils'
import { publicProductView } from '@/lib/shop/public-product'
import { ProductGallery } from '@/components/shop/ProductGallery'
import { ProductPurchasePanel } from '@/components/shop/ProductPurchasePanel'

/**
 * One product's public page, server-rendered.
 *
 * It used to be a client component that fetched /api/products/[slug] in the
 * browser. Everything that makes a product page worth indexing -- the name,
 * the price, the description, the stock line -- arrived after that fetch, so a
 * crawler that does not run scripts saw a grey loading skeleton and left. The
 * sibling layout had been given server-rendered metadata and a Product schema
 * node to compensate, but metadata describing a page whose body is empty is
 * only half an answer.
 *
 * Now the body is HTML. The two things that genuinely need to be interactive
 * are client islands: the image gallery and the quantity-and-cart panel.
 *
 * `force-dynamic` because the price includes the admin transaction fee, which
 * an admin can change at any time, and because an unpublished product is
 * visible to its own seller -- both make this per-request, not cacheable.
 */
export const dynamic = 'force-dynamic'

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const product = await publicProductView(slug)

  // A real 404, not a soft one. The old page rendered "Product Not Found" with
  // a 200, which teaches a crawler that every bad slug is a valid thin page.
  if (!product) notFound()

  return (
    <div className="container mx-auto px-4 py-8">
      <Link
        href="/shop"
        className="inline-flex items-center gap-2 text-gray-600 hover:text-plum-800 mb-6"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Shop
      </Link>

      <div className="grid md:grid-cols-2 gap-8">
        <ProductGallery images={product.images} name={product.name} />

        <div>
          {product.category && (
            <Badge variant="outline" className="mb-2">
              {product.category}
            </Badge>
          )}
          <h1 className="text-3xl font-bold font-serif mb-2">{product.name}</h1>

          <div className="flex items-baseline gap-3 mb-2">
            <span className="text-3xl font-bold text-plum-800">
              {formatCurrency(product.displayPrice)}
            </span>
            {product.compareAtPrice !== null && (
              <span className="text-xl text-gray-500 line-through">
                {formatCurrency(product.compareAtPrice)}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mb-6">
            Includes transaction fees
            {product.shippingPerUnit
              ? ` -- plus ${formatCurrency(product.shippingPerUnit)} shipping`
              : ''}
            . Tax, where it applies, is added at checkout.
          </p>

          {/*
            whitespace-pre-wrap so an authored description keeps its paragraphs.
            The old page collapsed them into one block.
          */}
          <p className="text-gray-600 mb-6 leading-relaxed whitespace-pre-wrap">
            {product.longDescription ?? product.description}
          </p>

          {product.isPhysical && (
            <div className="flex items-center gap-3 mb-4 text-sm text-gray-600">
              <Truck className="h-4 w-4" />
              <span>Free shipping on orders over $50</span>
            </div>
          )}

          <ProductPurchasePanel
            productId={product.id}
            name={product.name}
            slug={product.slug}
            price={product.displayPrice}
            image={product.images[0]}
            inStock={product.inStock}
            isPhysical={product.isPhysical}
            inventory={product.inventory}
          />

          {product.tags.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-6">
              {product.tags.map((tag) => (
                <Badge key={tag} variant="outline">
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
