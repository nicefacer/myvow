'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import Image from 'next/image'
import { useProduct } from '@/hooks/use-products'
import { useCart } from '@/hooks/use-cart'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { formatCurrency } from '@/lib/utils'
import { ShoppingCart, Minus, Plus, Heart, Share2, ArrowLeft, Star, Truck } from 'lucide-react'
import Link from 'next/link'

export default function ProductDetailPage() {
  const params = useParams()
  const slug = params.slug as string
  const { product, loading, error } = useProduct(slug)
  const { addItem } = useCart()
  const [quantity, setQuantity] = useState(1)
  const [selectedImage, setSelectedImage] = useState(0)

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-16">
        <div className="grid md:grid-cols-2 gap-8">
          <div className="aspect-square bg-gray-200 animate-pulse rounded-lg" />
          <div className="space-y-4">
            <div className="h-8 bg-gray-200 animate-pulse rounded w-3/4" />
            <div className="h-6 bg-gray-200 animate-pulse rounded w-1/4" />
            <div className="h-24 bg-gray-200 animate-pulse rounded" />
          </div>
        </div>
      </div>
    )
  }

  if (error || !product) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h2 className="text-2xl font-bold mb-4">Product Not Found</h2>
        <Link href="/shop"><Button>Back to Shop</Button></Link>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <Link href="/shop" className="inline-flex items-center gap-2 text-gray-600 hover:text-plum-800 mb-6">
        <ArrowLeft className="h-4 w-4" /> Back to Shop
      </Link>

      <div className="grid md:grid-cols-2 gap-8">
        {/* Images */}
        <div>
          <div className="aspect-square bg-gray-100 rounded-lg overflow-hidden relative">
            {product.images?.[selectedImage] ? (
              <Image src={product.images[selectedImage]} alt={product.name} fill className="object-cover" />
            ) : (
              <div className="flex items-center justify-center h-full text-gray-400">
                <ShoppingCart className="h-20 w-20" />
              </div>
            )}
          </div>
          {product.images?.length > 1 && (
            <div className="flex gap-2 mt-4">
              {product.images.map((img: string, i: number) => (
                <button
                  key={i}
                  onClick={() => setSelectedImage(i)}
                  className={`w-16 h-16 rounded border-2 overflow-hidden ${i === selectedImage ? 'border-plum-800' : 'border-gray-200'}`}
                >
                  <Image src={img} alt="" width={64} height={64} className="object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Details */}
        <div>
          <Badge variant="outline" className="mb-2">{product.category}</Badge>
          <h1 className="text-3xl font-bold font-serif mb-2">{product.name}</h1>

          <div className="flex items-center gap-4 mb-4">
            <div className="flex items-center gap-1">
              {Array.from({ length: 5 }).map((_, i) => (
                <Star key={i} className={`h-4 w-4 ${i < 4 ? 'text-rose-400 fill-rose-400' : 'text-gray-300'}`} />
              ))}
            </div>
            <span className="text-sm text-gray-500">(Reviews)</span>
          </div>

          <div className="flex items-baseline gap-3 mb-6">
            <span className="text-3xl font-bold text-plum-800">{formatCurrency(product.displayPrice ?? product.price)}</span>
            {product.compareAtPrice && (
              <span className="text-xl text-gray-400 line-through">{formatCurrency(product.compareAtPrice)}</span>
            )}
          </div>
          <p className="text-xs text-slate-500">Includes transaction fees{product.shippingPerUnit ? ` -- plus ${formatCurrency(product.shippingPerUnit)} shipping` : ''}. Tax, where it applies, is added at checkout.</p>

          <p className="text-gray-600 mb-6 leading-relaxed">{product.description}</p>

          <div className="flex items-center gap-3 mb-4 text-sm text-gray-600">
            <Truck className="h-4 w-4" />
            <span>Free shipping on orders over $50</span>
          </div>

          <div className="flex items-center gap-4 mb-6">
            <div className="flex items-center border rounded-lg">
              <button onClick={() => setQuantity(q => Math.max(1, q - 1))} className="p-2 hover:bg-gray-100"><Minus className="h-4 w-4" /></button>
              <span className="px-4 py-2 font-medium">{quantity}</span>
              <button onClick={() => setQuantity(q => q + 1)} className="p-2 hover:bg-gray-100"><Plus className="h-4 w-4" /></button>
            </div>
            <span className="text-sm text-gray-500">
              {product.isPhysical === false ? 'Digital download' : product.inventory > 0 ? `${product.inventory} in stock` : 'Out of stock'}
            </span>
          </div>

          <div className="flex gap-3">
            <Button
              className="flex-1 gap-2"
              size="lg"
              disabled={product.isPhysical !== false && product.inventory < 1}
              onClick={() => {
                for (let i = 0; i < quantity; i++) {
                  addItem({ productId: product.id, name: product.name, slug: product.slug, price: product.displayPrice ?? product.price, image: product.images?.[0] })
                }
              }}
            >
              <ShoppingCart className="h-5 w-5" />
              Add to Cart
            </Button>
            <Button variant="outline" size="lg"><Heart className="h-5 w-5" /></Button>
            <Button variant="outline" size="lg"><Share2 className="h-5 w-5" /></Button>
          </div>

          {product.tags?.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-6">
              {product.tags.map((tag: string) => (
                <Badge key={tag} variant="outline">{tag}</Badge>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
