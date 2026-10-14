'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useProduct } from '@/hooks/use-products'
import { useCart } from '@/hooks/use-cart'
import { Button } from '@/components/ui/button'
import { formatCurrency } from '@/lib/utils'
import { ArrowLeft, Loader2, ShoppingCart } from 'lucide-react'

export function ProductDetail({ slug, basePath }: { slug: string; basePath: string }) {
  const { product, loading, error } = useProduct(slug)
  const { addItem } = useCart()

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
      </div>
    )
  }
  if (error || !product) {
    return <p className="text-sm text-slate-500 py-10 text-center">Product not found.</p>
  }

  return (
    <div className="max-w-4xl space-y-6">
      <Link href={`${basePath}/shop`} className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-plum-800">
        <ArrowLeft className="h-4 w-4" /> Back to shop
      </Link>

      <div className="grid md:grid-cols-2 gap-8">
        <div className="aspect-square bg-gray-100 rounded-xl relative overflow-hidden">
          {product.images?.[0] ? (
            <Image src={product.images[0]} alt={product.name} fill className="object-cover" />
          ) : (
            <div className="flex items-center justify-center h-full text-gray-400">
              <ShoppingCart className="h-16 w-16" />
            </div>
          )}
        </div>
        <div className="space-y-4">
          <h1 className="text-2xl font-bold text-mv-plum">{product.name}</h1>
          <p className="text-slate-500">{product.category}</p>
          <p className="text-2xl font-bold text-plum-800">{formatCurrency(product.displayPrice ?? product.price)}</p>
          <p className="text-xs text-slate-500">Includes transaction fees{product.shippingPerUnit ? ` -- plus ${formatCurrency(product.shippingPerUnit)} shipping` : ''}. Tax, where it applies, is added at checkout.</p>
          <p className="text-slate-700 whitespace-pre-wrap">{product.description}</p>
          <Button
            size="lg"
            className="w-full"
            disabled={product.isPhysical !== false && product.inventory < 1}
            onClick={() => addItem({
              productId: product.id, name: product.name,
              slug: product.slug, price: product.displayPrice ?? product.price,
              image: product.images?.[0],
            })}
          >
            {product.isPhysical !== false && product.inventory < 1 ? 'Out of Stock' : 'Add to Cart'}
          </Button>
        </div>
      </div>
    </div>
  )
}
