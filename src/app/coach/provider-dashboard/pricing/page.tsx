import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { Plus } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DiscountCodeList } from '@/components/coach/DiscountCodeList'
import { ProductList, type ProductRow } from '@/components/coach/ProductList'
import { listProducts, resolveOwnerProfile } from '@/lib/coach-products/products'
import { readStorefront } from '@/lib/coach-storefront/store'
import { listServices } from '@/lib/coach-storefront/services'
import { StorefrontEditor } from '@/components/coach/storefront/StorefrontEditor'

export const metadata = { title: 'My Services | MyVow Coach' }
export const dynamic = 'force-dynamic'

export default async function MyServicesPage() {
  const session = await getServerSession(authOptions)
  const user = session?.user?.email
    ? await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
    : null

  const profile = user ? await resolveOwnerProfile(user.id) : null
  const handleRow = profile
    ? await prisma.coachProfile.findUnique({ where: { id: profile.id }, select: { handle: true } })
    : null

  const products = profile ? await listProducts(profile.id) : []
  const storefront = profile ? await readStorefront(profile.id) : null
  const services = profile ? await listServices(profile.id) : []
  const rows: ProductRow[] = products.map((p) => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    productType: p.productType,
    visibility: p.visibility,
    ratingAverage: p.ratingAverage,
    ratingCount: p.ratingCount,
    reviewCount: p._count.reviews,
    currency: p.packages[0]?.currency ?? 'USD',
    packages: p.packages.map((pk) => ({ tier: pk.tier, priceCents: pk.priceCents })),
  }))

  const counselor = user
    ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
    : null
  const codes = counselor
    ? await prisma.discountCode.findMany({
        where: { ownerCounselorId: counselor.id },
        orderBy: { createdAt: 'desc' },
      })
    : []

  return (
    <div className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl">My Services</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Build your storefront: arrange the sections, write your details, set your session
            cards and your products. Discounts you set come out of your share, not the
            platform&rsquo;s.
          </p>
        </div>
        {profile && (
          <Link
            href="/coach/provider-dashboard/pricing/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-plum-700"
          >
            <Plus className="w-4 h-4" /> New product
          </Link>
        )}
      </div>

      {!profile ? (
        <Card className="mt-6">
          <CardContent className="py-6">
            <p className="text-sm text-slate-500">
              Storefronts belong to coaches. This page is empty because this account is staff or
              admin rather than an approved coach.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
        <StorefrontEditor
          initialProfile={storefront!.profile!}
          initialSections={storefront!.sections}
          initialServices={services}
          handle={handleRow?.handle ?? null}
          profileId={profile.id}
        />
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">Your products</CardTitle>
          </CardHeader>
          <CardContent>
            <ProductList initial={rows} coachHandle={handleRow?.handle ?? null} />
          </CardContent>
        </Card>
        </>
      )}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Discount codes</CardTitle>
        </CardHeader>
        <CardContent>
          <DiscountCodeList
            initial={codes.map((c) => ({
              id: c.id,
              code: c.code,
              discountType: c.discountType,
              discountValue: c.discountValue,
              currency: c.currency,
              maxRedemptions: c.maxRedemptions,
              currentRedemptions: c.currentRedemptions,
              isActive: c.isActive,
              isSingleUse: c.isSingleUse,
              validUntil: c.validUntil.toISOString(),
              note: c.note,
            }))}
          />
        </CardContent>
      </Card>
    </div>
  )
}
