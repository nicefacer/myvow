import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { ShopBrowser } from '@/components/shop/ShopBrowser'
import { RecommendedForYou } from '@/components/shop/RecommendedForYou'

export const metadata: Metadata = { title: 'Shop · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientShopPage() {
  const user = await requireUser('/auth/c/login')
  return (
    <div className="space-y-10">
      <RecommendedForYou userId={user.id} basePath="/client/dashboard" />
      <ShopBrowser basePath="/client/dashboard" />
    </div>
  )
}
