'use client'

import { useState, useEffect, useCallback } from 'react'

interface Product {
  id: string
  name: string
  slug: string
  description: string
  category: string
  price: number
  /** Slice 23: the price to show -- product price plus transaction fees. */
  displayPrice?: number
  /** The product price alone (what the seller receives). */
  basePrice?: number
  transactionFees?: number
  /** Physical goods only: shipping per unit, shown separately. */
  shippingPerUnit?: number | null
  compareAtPrice?: number
  inventory: number
  /** Digital products have no stock; only physical goods sell out. */
  isPhysical?: boolean
  /**
   * Arrays, and now genuinely arrays. These two are stored as strings -- a
   * JSON array for images, a comma-joined list for tags -- and nothing used to
   * decode them, so this declaration was a promise the data did not keep:
   * `images[0]` returned the character `[` and `tags.map` threw. Both
   * /api/products routes decode them now (lib/shop/serialize.ts), so anything
   * reading this type gets what it says.
   */
  images: string[]
  tags: string[]
  featured: boolean
  status: string
}

interface UseProductsOptions {
  category?: string
  featured?: boolean
  search?: string
  page?: number
  limit?: number
}

export function useProducts(options: UseProductsOptions = {}) {
  const [products, setProducts] = useState<Product[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchProducts = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (options.category) params.set('category', options.category)
      if (options.featured) params.set('featured', 'true')
      if (options.search) params.set('search', options.search)
      if (options.page) params.set('page', String(options.page))
      if (options.limit) params.set('limit', String(options.limit))

      const res = await fetch(`/api/products?${params}`)
      if (!res.ok) throw new Error('Failed to fetch products')
      const data = await res.json()
      setProducts(data.products)
      setTotal(data.total)
      setTotalPages(data.totalPages)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [options.category, options.featured, options.search, options.page, options.limit])

  useEffect(() => { fetchProducts() }, [fetchProducts])

  return { products, total, totalPages, loading, error, refetch: fetchProducts }
}

export function useProduct(slug: string) {
  const [product, setProduct] = useState<Product | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!slug) return
    setLoading(true)
    fetch(`/api/products/${encodeURIComponent(slug)}`)
      .then(res => {
        if (!res.ok) throw new Error('Product not found')
        return res.json()
      })
      .then(data => setProduct(data.product))
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [slug])

  return { product, loading, error }
}
