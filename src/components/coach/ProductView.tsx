import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getServerSession } from 'next-auth'
import {
  ArrowLeft,
  Star,
  Check,
  ShieldCheck,
  Languages,
  MapPin,
  Calendar,
  MessageSquare,
} from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { BuyPackageButton } from '@/components/coach/BuyPackageButton'
import { StorefrontClickTracker } from '@/components/coach/storefront/StorefrontClickTracker'
import { recordEvent, recordForHandle } from '@/lib/coach-storefront/events'
import { getPublishedProductByHandleSlug } from '@/lib/coach-products/public'
import { fromPriceCents, formatPriceCents, effectivePriceCents, discountActive, orderPackages } from '@/lib/coach-products/pricing'
import { DELIVERY_METHOD_LABEL, type DeliveryMethod } from '@/lib/coach-products/enums'
import { ProductReviews, type ReviewItem } from '@/components/coach/ProductReviews'

function authorLabel(user: { firstName: string | null; lastName: string | null }): string {
  const first = user.firstName?.trim()
  const lastInitial = user.lastName?.trim()?.[0]
  if (first) return lastInitial ? `${first} ${lastInitial}.` : first
  return 'MyVow member'
}

/**
 * The product page body, shared by the public storefront and the
 * client-dashboard marketplace. Purchase (checkout) and review flows are the
 * existing ones; only the in-site links follow `basePath`.
 */
export async function ProductView({
  handle,
  productSlug,
  basePath = '/coach/meet-your-coach',
  embedded = false,
}: {
  handle: string
  productSlug: string
  basePath?: string
  embedded?: boolean
}) {
  const data = await getPublishedProductByHandleSlug(handle, productSlug)
  if (!data) {
    // Spec 6.1: the handle resolves but the product does not -- a link a buyer
    // followed and missed. recordForHandle records nothing when the handle
    // itself is unknown: that miss belongs to no coach.
    await recordForHandle(handle, { kind: 'NOT_FOUND', targetKey: `product:${productSlug}` })
    notFound()
  }
  const { profile, product } = data

  const session = await getServerSession(authOptions)
  const viewerSignedIn = Boolean(session?.user)
  const viewerId = (session?.user as { id?: string } | undefined)?.id
  if (viewerId !== data.profile.userId) {
    await recordEvent({ profileId: profile.id, kind: 'PRODUCT_VIEW', targetKey: `product:${product.slug}` })
  }

  const packages = orderPackages(product.packages)
  const from = fromPriceCents(product.packages.map((p) => ({ tier: p.tier, priceCents: p.priceCents })))
  const currency = product.packages[0]?.currency ?? 'USD'

  const images = product.media.filter((m) => m.kind === 'IMAGE')
  const heroRow = images.find((m) => m.id === product.heroMediaId) ?? images[0] ?? null

  const reviews: ReviewItem[] = product.reviews.map((r) => ({
    id: r.id,
    overall: r.overall,
    communication: r.communication,
    knowledge: r.knowledge,
    helpfulness: r.helpfulness,
    wouldRecommend: r.wouldRecommend,
    comment: r.comment,
    authorLabel: authorLabel(r.user),
    createdAt: r.createdAt.toISOString(),
  }))

  const verified = profile.counselor?.isApproved ?? false
  // Slice 22c: buying goes through the product checkout, not the membership
  // checkout the old /coach/checkout link reached (which ignored both ids).
  const returnPath = `${basePath}/${handle}/${productSlug}`

  return (
    <div className={embedded ? 'bg-mv-mist-soft pb-16' : 'min-h-screen bg-mv-mist-soft pb-16'}>
      {viewerId !== data.profile.userId && <StorefrontClickTracker handle={handle} />}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <Link
          href={`${basePath}/${handle}`}
          className="inline-flex items-center gap-1.5 text-sm text-mv-ink/65 hover:text-mv-plum mb-4"
        >
          <ArrowLeft className="w-4 h-4" /> Back to {profile.displayName}
        </Link>

        <div className="grid lg:grid-cols-3 gap-6">
          {/* Main */}
          <div className="lg:col-span-2 space-y-6">
            {/* Hero + title */}
            <div className="rounded-3xl border border-mv-plum/10 bg-white overflow-hidden">
              {heroRow && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/media/objects/${heroRow.mediaObjectId}`} alt="" className="w-full h-56 sm:h-72 object-cover" />
              )}
              <div className="p-6 sm:p-7">
                <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum">{product.title}</h1>
                {product.tagline && <p className="text-mv-ink/65 mt-2">{product.tagline}</p>}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 text-sm">
                  {product.ratingCount > 0 && (
                    <span className="flex items-center gap-1.5 font-semibold text-mv-plum">
                      <Star className="w-4 h-4 fill-mv-rose text-mv-rose-ink" />
                      {product.ratingAverage.toFixed(1)}
                      <span className="font-normal text-mv-ink/65">({product.ratingCount} reviews)</span>
                    </span>
                  )}
                  <span className="text-mv-ink/65">By {profile.displayName}</span>
                  {verified && (
                    <span className="inline-flex items-center gap-1 text-mv-leaf font-medium">
                      <ShieldCheck className="w-4 h-4" /> Verified coach
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* About */}
            <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
              <h2 className="font-serif text-xl font-semibold text-mv-plum mb-3">About this service</h2>
              <p className="text-mv-ink/75 leading-relaxed whitespace-pre-line">{product.description}</p>
              {product.deliveryMethods.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-5">
                  {product.deliveryMethods.map((m) => (
                    <span key={m} className="text-xs px-3 py-1 rounded-full bg-mv-mist text-mv-plum/80">
                      {DELIVERY_METHOD_LABEL[m as DeliveryMethod] ?? m}
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* What you'll get */}
            {product.benefits.length > 0 && (
              <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
                <h2 className="font-serif text-xl font-semibold text-mv-plum mb-4">What you&rsquo;ll get</h2>
                <ul className="space-y-2.5">
                  {product.benefits.map((b) => (
                    <li key={b.id} className="flex items-start gap-2.5 text-mv-ink/75">
                      <Check className="w-4 h-4 text-mv-leaf shrink-0 mt-0.5" />
                      {b.text}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Packages */}
            {packages.length > 0 && (
              <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
                <h2 className="font-serif text-xl font-semibold text-mv-plum mb-4">Packages</h2>
                <div className="grid sm:grid-cols-3 gap-4">
                  {packages.map((pkg) => {
                    const price = effectivePriceCents({
                      tier: pkg.tier,
                      priceCents: pkg.priceCents,
                      originalPriceCents: pkg.originalPriceCents,
                      discountPercent: pkg.discountPercent,
                      discountEndsAt: pkg.discountEndsAt,
                    })
                    const onSale =
                      discountActive({
                        tier: pkg.tier,
                        priceCents: pkg.priceCents,
                        discountPercent: pkg.discountPercent,
                        discountEndsAt: pkg.discountEndsAt,
                      }) && pkg.originalPriceCents
                    return (
                      <div key={pkg.id} className="rounded-xl border border-mv-plum/10 p-4 flex flex-col">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-mv-plum/75">{pkg.tier}</p>
                        <p className="font-medium text-mv-plum mt-0.5">{pkg.name}</p>
                        <div className="mt-2">
                          <span className="font-serif text-xl font-semibold text-mv-plum">
                            {formatPriceCents(price, pkg.currency)}
                          </span>
                          {onSale && (
                            <span className="ml-2 text-sm text-mv-ink/65 line-through">
                              {formatPriceCents(pkg.originalPriceCents!, pkg.currency)}
                            </span>
                          )}
                        </div>
                        {pkg.description && <p className="text-sm text-mv-ink/65 mt-2 flex-1">{pkg.description}</p>}
                        <ul className="text-xs text-mv-ink/65 mt-3 space-y-1">
                          {pkg.sessionCount ? <li>{pkg.sessionCount} session(s)</li> : null}
                          {pkg.sessionLengthMinutes ? <li>{pkg.sessionLengthMinutes} min each</li> : null}
                          {pkg.deliveryDays ? <li>Delivered in {pkg.deliveryDays} day(s)</li> : null}
                          {pkg.emailSupport ? <li>Email support</li> : null}
                          {pkg.resources.map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                        </ul>
                        <BuyPackageButton
                          productId={product.id}
                          packageId={pkg.id}
                          signedIn={viewerSignedIn}
                          returnPath={returnPath}
                          track={`cta:choose-${pkg.tier.toLowerCase()}`}
                          className="mt-4 w-full text-center rounded-xl bg-mv-plum text-white px-4 py-2.5 text-sm font-semibold hover:bg-mv-plum-soft transition"
                        >
                          Choose {pkg.tier.toLowerCase()}
                        </BuyPackageButton>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {/* Gallery */}
            {images.length > 1 && (
              <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
                <h2 className="font-serif text-xl font-semibold text-mv-plum mb-4">Gallery</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {images.map((m) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={m.id}
                      src={`/api/media/objects/${m.mediaObjectId}`}
                      alt={m.caption ?? ''}
                      className="w-full h-28 object-cover rounded-xl"
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Reviews */}
            <ProductReviews productId={product.id} reviews={reviews} viewerSignedIn={viewerSignedIn} />

            {/* FAQ */}
            {product.faqs.length > 0 && (
              <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
                <h2 className="font-serif text-xl font-semibold text-mv-plum mb-4">Frequently asked questions</h2>
                <div className="space-y-4">
                  {product.faqs.map((f) => (
                    <div key={f.id}>
                      <p className="font-medium text-mv-plum">{f.question}</p>
                      <p className="text-sm text-mv-ink/70 mt-1 leading-relaxed">{f.answer}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Sticky sidebar */}
          <aside className="lg:sticky lg:top-6 h-fit space-y-4">
            <div className="rounded-2xl border border-mv-plum/10 bg-white p-6">
              <p className="text-sm text-mv-ink/65">Starting at</p>
              <p className="font-serif text-3xl font-semibold text-mv-plum">
                {from !== null ? formatPriceCents(from, currency) : 'Enquire'}
              </p>
              <BuyPackageButton
                productId={product.id}
                packageId={packages[0]?.id ?? null}
                signedIn={viewerSignedIn}
                returnPath={returnPath}
                track="cta:book-now"
                className="mt-5 flex items-center justify-center gap-2 w-full rounded-xl bg-mv-plum text-white px-5 py-3.5 text-sm font-semibold hover:bg-mv-plum-soft transition min-h-[48px]"
              >
                <Calendar className="w-4 h-4" /> Book now
              </BuyPackageButton>
              <Link
                href={`${basePath}/${handle}`}
                data-track="cta:message-coach"
                className="mt-2 flex items-center justify-center gap-2 w-full rounded-xl border border-mv-plum/20 text-mv-plum px-5 py-3 text-sm font-semibold hover:bg-mv-mist transition min-h-[44px]"
              >
                <MessageSquare className="w-4 h-4" /> Message coach
              </Link>
              <p className="text-[11px] text-mv-ink/65 mt-3 text-center leading-relaxed">
                Coaches are independent practitioners. MyVow facilitates the introduction and handles payment.
              </p>
            </div>

            <div className="rounded-2xl border border-mv-plum/10 bg-white p-6 space-y-2 text-sm">
              {verified && (
                <p className="flex items-center gap-2 text-mv-leaf font-medium">
                  <ShieldCheck className="w-4 h-4" /> Verified coach
                </p>
              )}
              {profile.location && (
                <p className="flex items-center gap-2 text-mv-ink/65">
                  <MapPin className="w-4 h-4" /> {profile.location}
                </p>
              )}
              {profile.languages.length > 0 && (
                <p className="flex items-center gap-2 text-mv-ink/65">
                  <Languages className="w-4 h-4" /> {profile.languages.join(', ')}
                </p>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}
