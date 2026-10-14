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
import { Search, ShoppingCart, Filter } from 'lucide-react'

const CATEGORIES = ['All', 'Books', 'Apparel', 'Devotionals', 'Music', 'Art', 'Accessories', 'Courses', 'Affiliates']

export default function ShopPage() {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string>()
  const [page, setPage] = useState(1)
  const { products, totalPages, loading } = useProducts({ search, category, page, limit: 12 })
  const { addItem, itemCount } = useCart()

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Hero */}
      <section className="bg-gradient-to-r from-plum-800 to-plum-900 text-white py-16">
        <div className="container mx-auto px-4 text-center">
          <h1 className="text-4xl font-bold font-serif mb-4">MyVow Shop</h1>
          <p className="text-lg text-rose-100 max-w-2xl mx-auto">
            Resources from MyVow and from the coaches, staff and ambassadors who serve with us. MyVow&rsquo;s own
            products support our ministry programs.
          </p>
        </div>
      </section>

      <div className="container mx-auto px-4 py-8">
        {/* Toolbar */}
        <div className="flex flex-col md:flex-row gap-4 mb-8">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input
              placeholder="Search products..."
              className="pl-10"
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1) }}
            />
          </div>
          <div className="flex gap-2 flex-wrap">
            {CATEGORIES.map(cat => (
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
          <Link href="/shop/cart">
            <Button variant="outline" className="gap-2">
              <ShoppingCart className="h-4 w-4" />
              Cart ({itemCount})
            </Button>
          </Link>
        </div>

        {/* Products Grid */}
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
          <div className="text-center py-20 text-gray-500">
            <Filter className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p className="text-lg">No products found</p>
            <p className="text-sm">Try adjusting your search or filters</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {products.map(product => (
              <Card key={product.id} className="overflow-hidden hover:shadow-lg transition-shadow">
                <Link href={`/shop/${product.slug}`}>
                  <div className="aspect-square bg-gray-100 relative">
                    {product.images?.[0] ? (
                      <Image src={product.images[0]} alt={product.name} fill className="object-cover" />
                    ) : (
                      <div className="flex items-center justify-center h-full text-gray-400">
                        <ShoppingCart className="h-12 w-12" />
                      </div>
                    )}
                    {product.featured && (
                      <Badge className="absolute top-2 right-2" variant="success">Featured</Badge>
                    )}
                  </div>
                </Link>
                <CardContent className="pt-4">
                  <Link href={`/shop/${product.slug}`}>
                    <h3 className="font-semibold hover:text-plum-800 transition-colors">{product.name}</h3>
                  </Link>
                  <p className="text-sm text-gray-500 mt-1">{product.category}</p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-lg font-bold text-plum-800">{formatCurrency(product.displayPrice ?? product.price)}</span>
                    {product.compareAtPrice && (
                      <span className="text-sm text-gray-400 line-through">{formatCurrency(product.compareAtPrice)}</span>
                    )}
                  </div>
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

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex justify-center gap-2 mt-8">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>
            <span className="flex items-center px-4 text-sm text-gray-600">Page {page} of {totalPages}</span>
            <Button variant="outline" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next</Button>
          </div>
        )}
      </div>
    </div>
  )
}
