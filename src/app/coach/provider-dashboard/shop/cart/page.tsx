import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { CartPanel } from '@/components/shop/CartPanel'

export const metadata: Metadata = { title: 'Cart | MyVow' }
export const dynamic = 'force-dynamic'

export default async function CoachCartPage() {
  await requireUser('/auth/o/login')
  return <CartPanel basePath="/coach/provider-dashboard" />
}
