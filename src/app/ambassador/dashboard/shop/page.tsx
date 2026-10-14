import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { MyShopHub, parseMyShopTab } from '@/components/shop/MyShopHub'

export const metadata: Metadata = { title: 'My Shop | MyVow' }
export const dynamic = 'force-dynamic'

/** My Shop: browse and buy, my purchases, sell -- with activity metrics. */
export default async function AmbassadorMyShopPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const user = await requireUser('/auth/a/login')
  const { tab } = await searchParams
  return <MyShopHub userId={user.id} basePath="/ambassador/dashboard" tab={parseMyShopTab(tab)} earningsPath="/ambassador/dashboard/earnings" />
}
