import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { CartPanel } from '@/components/shop/CartPanel'

export const metadata: Metadata = { title: 'Cart · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorCartPage() {
  await requireUser('/auth/a/login')
  return <CartPanel basePath="/ambassador/dashboard" />
}
