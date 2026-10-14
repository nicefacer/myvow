import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { MyShopPanel } from '@/components/shop/MyShopPanel'

export const metadata: Metadata = { title: 'My Shop | MyVow' }
export const dynamic = 'force-dynamic'

/** Slice 23: this seller's own listings, sales and balance. */
export default async function MyShopPage() {
  await requireUser('/auth/a/login')
  return <MyShopPanel shopPath={'/ambassador/dashboard/shop'} earningsPath="/ambassador/dashboard/earnings" />
}
