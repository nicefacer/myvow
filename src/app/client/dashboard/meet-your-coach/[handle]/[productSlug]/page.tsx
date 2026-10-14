import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { ProductView } from '@/components/coach/ProductView'

export const metadata: Metadata = { title: 'Meet your coach · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientCoachProductPage({
  params,
}: {
  params: Promise<{ handle: string; productSlug: string }>
}) {
  await requireUser('/auth/c/login')
  const { handle, productSlug } = await params
  return (
    <ProductView
      handle={handle}
      productSlug={productSlug}
      embedded
      basePath="/client/dashboard/meet-your-coach"
    />
  )
}
