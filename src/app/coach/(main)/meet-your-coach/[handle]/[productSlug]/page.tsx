import { getPublishedProductByHandleSlug } from '@/lib/coach-products/public'
import { ProductView } from '@/components/coach/ProductView'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ handle: string; productSlug: string }> }

export async function generateMetadata({ params }: Params) {
  const { handle, productSlug } = await params
  const data = await getPublishedProductByHandleSlug(handle, productSlug)
  if (!data) return { title: 'Product not found · MyVow' }
  return {
    title: data.product.metaTitle || `${data.product.title} · ${data.profile.displayName} · MyVow`,
    description: data.product.metaDescription || data.product.tagline || undefined,
  }
}

export default async function ProductPage({ params }: Params) {
  const { handle, productSlug } = await params
  return <ProductView handle={handle} productSlug={productSlug} />
}
