import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { CartPanel } from '@/components/shop/CartPanel'

export const metadata: Metadata = { title: 'Cart · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientCartPage() {
  await requireUser('/auth/c/login')
  return <CartPanel basePath="/client/dashboard" />
}
