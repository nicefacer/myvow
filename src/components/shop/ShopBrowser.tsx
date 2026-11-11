'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useProducts } from '@/hooks/use-products'
import { useCart } from '@/hooks/use-cart'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { formatCurrency } from '@/lib/utils'
import { Search, ShoppingCart } from 'lucide-react'

const CATEGORIES = ['All', 'Books', 'Apparel', 'Devotionals', 'Music', 'Art', 'Accessories', 'Courses']

/**
 * The dashboard shop browser, shared by client/ambassador/staff dashboards.
 * `basePath` is the dashboard root (e.g. "/client/dashboard") so product
 * links, the cart link and add-to-cart all stay inside the right portal.
 * Reuses the existing useProducts/useCart hooks -- same cart, same catalogue
 * as the public /shop.
 */
export function ShopBrowser({ basePath, showHeading = true }: { basePath: string; showHeading?: boolean }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string>()
  const [page, setPage] = useState(1)
  const { products, totalPages, loading } = useProducts({ search, category, page, limit: 12 })
  const { addItem, itemCount } = useCart()

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        {showHeading ? (
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Shop</h1>
            <p className="text-slate-500 mt-1">Every purchase supports MyVow&rsquo;s ministry programs.</p>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Every purchase supports MyVow&rsquo;s ministry programs.</p>
        )}
        <Link href={`${basePath}/shop/cart`}>
          <Button variant="outline" className="gap-2">
            <ShoppingCart className="h-4 w-4" />
            Cart ({itemCount})
          </Button>
        </Link>
      </div>

      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
          <Input aria-label="Search products"
            placeholder="Search products…"
            className="pl-10"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {CATEGORIES.map((cat) => (
            <Button
              key={cat}
              variant={category === (cat === 'All' ? undefined : cat) ? 'default' : 'outline'}
              size="sm"
              onClick={() => { setCategory(cat === 'All' ? undefined : cat); setPage(1) }}
            >
              {cat}
            </Button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {Array.from({ length: 8 }).map((_, i) => (
            <Card key={i} className="animate-pulse">
              <div className="aspect-square bg-gray-200 rounded-t-lg" />
              <CardContent className="pt-4 space-y-2">
                <div className="h-4 bg-gray-200 rounded w-3/4" />
                <div className="h-4 bg-gray-200 rounded w-1/2" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : products.length === 0 ? (
        <p className="text-sm text-slate-500 py-10 text-center">No products found.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {products.map((product) => (
            <Card key={product.id} className="overflow-hidden hover:shadow-lg transition-shadow">
              <Link href={`${basePath}/shop/${product.slug}`}>
                <div className="aspect-square bg-gray-100 relative">
                  {product.images?.[0] ? (
                    <Image src={product.images[0]} alt={product.name} fill className="object-cover" />
                  ) : (
                    <div className="flex items-center justify-center h-full text-gray-500">
                      <ShoppingCart className="h-12 w-12" />
                    </div>
                  )}
                  {product.featured && (
                    <Badge className="absolute top-2 right-2" variant="success">Featured</Badge>
                  )}
                </div>
              </Link>
              <CardContent className="pt-4">
                <Link href={`${basePath}/shop/${product.slug}`}>
                  <h3 className="font-semibold hover:text-plum-800 transition-colors">{product.name}</h3>
                </Link>
                <p className="text-sm text-gray-500 mt-1">{product.category}</p>
                <span className="text-lg font-bold text-plum-800">{formatCurrency(product.displayPrice ?? product.price)}</span>
              </CardContent>
              <CardFooter>
                <Button
                  className="w-full"
                  onClick={() => addItem({
                    productId: product.id, name: product.name,
                    slug: product.slug, price: product.displayPrice ?? product.price,
                    image: product.images?.[0],
                  })}
                  disabled={product.isPhysical !== false && product.inventory < 1}
                >
                  {product.isPhysical !== false && product.inventory < 1 ? 'Out of Stock' : 'Add to Cart'}
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex justify-center gap-2">
          <Button variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="flex items-center px-4 text-sm text-gray-600">Page {page} of {totalPages}</span>
          <Button variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}
    </div>
  )
}
