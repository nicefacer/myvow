import Link from 'next/link'
import { Star } from 'lucide-react'
import { fromPriceCents, formatPriceCents } from '@/lib/coach-products/pricing'
import { PRODUCT_TYPE_LABEL, type ProductType } from '@/lib/coach-products/enums'

interface StoreProduct {
  id: string
  slug: string
  title: string
  tagline: string | null
  productType: string
  ratingAverage: number
  ratingCount: number
  heroMediaId: string | null
  packages: { tier: 'BASIC' | 'STANDARD' | 'PREMIUM'; priceCents: number; currency: string }[]
  media: { id: string; mediaObjectId: string }[]
}

/** The "Products & Services" section on a coach's public store page. */
export function ProductStoreSection({
  handle,
  products,
  heading = 'Products & Services',
  body,
  basePath = '/coach/meet-your-coach',
}: {
  handle: string
  products: StoreProduct[]
  /** The coach's own heading for this section, when she wrote one. */
  heading?: string
  body?: string
  basePath?: string
}) {
  return (
    <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
      <h2 className="font-serif text-xl font-semibold text-mv-plum mb-5">{heading}</h2>
      {body && (
        <p className="text-mv-ink/75 leading-relaxed whitespace-pre-line mb-5">{body}</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {products.map((product) => {
          const from = fromPriceCents(
            product.packages.map((p) => ({ tier: p.tier, priceCents: p.priceCents }))
          )
          const currency = product.packages[0]?.currency ?? 'USD'
          // The hero is the chosen media row, else the first attached image.
          const heroRow =
            product.media.find((m) => m.id === product.heroMediaId) ?? product.media[0] ?? null
          return (
            <Link
              key={product.id}
              href={`${basePath}/${handle}/${product.slug}`}
              data-track={`product:${product.slug}`}
              className="group rounded-xl border border-mv-plum/10 overflow-hidden hover:border-mv-rose/50 transition-colors"
            >
              <div className="h-32 bg-mv-mist overflow-hidden">
                {heroRow ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/media/objects/${heroRow.mediaObjectId}`}
                    alt=""
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-mv-plum/30 text-xs">
                    {PRODUCT_TYPE_LABEL[product.productType as ProductType] ?? 'Service'}
                  </div>
                )}
              </div>
              <div className="p-4">
                <p className="text-[11px] font-medium uppercase tracking-wide text-mv-plum/75">
                  {PRODUCT_TYPE_LABEL[product.productType as ProductType] ?? 'Service'}
                </p>
                <h3 className="font-medium text-mv-plum group-hover:text-mv-rose-ink transition-colors mt-0.5">
                  {product.title}
                </h3>
                {product.tagline && <p className="text-sm text-mv-ink/65 mt-1 line-clamp-2">{product.tagline}</p>}
                <div className="flex items-center justify-between mt-3">
                  <span className="text-sm font-semibold text-mv-plum">
                    {from !== null ? `From ${formatPriceCents(from, currency)}` : 'Enquire'}
                  </span>
                  {product.ratingCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs text-mv-ink/65">
                      <Star className="w-3.5 h-3.5 fill-mv-rose text-mv-rose-ink" />
                      {product.ratingAverage.toFixed(1)} ({product.ratingCount})
                    </span>
                  )}
                </div>
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
