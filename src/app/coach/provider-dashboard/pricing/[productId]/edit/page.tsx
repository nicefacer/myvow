import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { ArrowLeft } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import ProductWizard from '@/components/coach/product-wizard/ProductWizard'
import { getOwnedProduct, resolveOwnerProfile } from '@/lib/coach-products/products'
import type { ProductDraft } from '@/components/coach/product-wizard/types'
import type { ProductType, DeliveryMethod } from '@/lib/coach-products/enums'

export const metadata = { title: 'Edit product | MyVow Coach' }
export const dynamic = 'force-dynamic'

/** Minor units -> a dollars string for the wizard's text inputs. */
function toDollars(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return ''
  return (cents / 100).toFixed(2)
}

export default async function EditProductPage({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params
  const session = await getServerSession(authOptions)
  const user = session?.user?.email
    ? await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
    : null
  const profile = user ? await resolveOwnerProfile(user.id) : null
  if (!profile) notFound()

  const product = await getOwnedProduct(profile.id, productId)
  if (!product) notFound()

  const initial: ProductDraft = {
    id: product.id,
    productType: product.productType as ProductType,
    title: product.title,
    tagline: product.tagline ?? '',
    category: product.category ?? '',
    subcategory: product.subcategory ?? '',
    language: product.language ?? '',
    deliveryMethods: product.deliveryMethods as DeliveryMethod[],
    description: product.description,
    benefits: product.benefits.map((b) => b.text),
    packages: product.packages.map((p) => ({
      tier: p.tier,
      name: p.name,
      description: p.description ?? '',
      priceDollars: toDollars(p.priceCents),
      sessionLengthMinutes: p.sessionLengthMinutes?.toString() ?? '',
      sessionCount: p.sessionCount?.toString() ?? '',
      deliveryDays: p.deliveryDays?.toString() ?? '',
      emailSupport: p.emailSupport,
      resources: p.resources,
      originalPriceDollars: toDollars(p.originalPriceCents),
      discountPercent: p.discountPercent?.toString() ?? '',
      discountEndsAt: p.discountEndsAt ? p.discountEndsAt.toISOString().slice(0, 10) : '',
      couponCode: p.couponCode ?? '',
    })),
    extras: product.extras.map((e) => ({ title: e.title, priceDollars: toDollars(e.priceCents) })),
    faqs: product.faqs.map((f) => ({ question: f.question, answer: f.answer })),
    media: product.media.map((m) => ({
      id: m.id,
      mediaObjectId: m.mediaObjectId,
      kind: m.kind,
      caption: m.caption,
      sortOrder: m.sortOrder,
    })),
    heroMediaId: product.heroMediaId,
    bookingRequired: product.bookingRequired,
    timezone: product.timezone ?? '',
    workingDays: product.workingDays,
    hoursStart: product.hoursStart ?? '',
    hoursEnd: product.hoursEnd ?? '',
    metaTitle: product.metaTitle ?? '',
    metaDescription: product.metaDescription ?? '',
    visibility: product.visibility,
  }

  return (
    <div className="p-6">
      <Link
        href="/coach/provider-dashboard/pricing"
        className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 mb-4"
      >
        <ArrowLeft className="w-4 h-4" /> Back to My Services
      </Link>
      <h1 className="font-serif text-2xl mb-6">Edit product</h1>
      <ProductWizard initial={initial} />
    </div>
  )
}
