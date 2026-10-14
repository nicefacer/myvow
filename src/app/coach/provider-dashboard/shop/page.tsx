import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { MyShopPanel } from '@/components/shop/MyShopPanel'
import { mainSiteHref } from '@/lib/site-urls'

export const metadata: Metadata = { title: 'My Shop | MyVow' }
export const dynamic = 'force-dynamic'

/** Slice 23: this seller's own listings, sales and balance. */
export default async function MyShopPage() {
  await requireUser('/auth/o/login')
  return <MyShopPanel shopPath={mainSiteHref('/shop')} earningsPath="/coach/provider-dashboard/earnings" />
}
