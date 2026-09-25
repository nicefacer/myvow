import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { ProductDetail } from '@/components/shop/ProductDetail'

export const metadata: Metadata = { title: 'Product · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StaffProductPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireUser('/auth/s/login')
  const { slug } = await params
  return <ProductDetail slug={slug} basePath="/staff/dashboard" />
}
