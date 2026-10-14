import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { MyShopHub, parseMyShopTab } from '@/components/shop/MyShopHub'

export const metadata: Metadata = { title: 'My Shop | MyVow' }
export const dynamic = 'force-dynamic'

/** My Shop: browse and buy, my purchases, sell -- with activity metrics. */
export default async function CoachMyShopPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const user = await requireUser('/auth/o/login')
  const { tab } = await searchParams
  return <MyShopHub userId={user.id} basePath="/coach/provider-dashboard" tab={parseMyShopTab(tab)} earningsPath="/coach/provider-dashboard/earnings" />
}
