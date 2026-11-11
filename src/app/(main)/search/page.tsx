'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatCurrency } from '@/lib/utils'
import { Search as SearchIcon, ShoppingBag, BookOpen, Calendar, X, Loader2 } from 'lucide-react'

export default function SearchPage() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<any>(null)
  const [loading, setLoading] = useState(false)

  const search = useCallback(async (q: string) => {
    if (q.length < 2) { setResults(null); return }
    setLoading(true)
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`)
      const data = await res.json()
      setResults(data.results)
    } catch {}
    setLoading(false)
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => search(query), 300)
    return () => clearTimeout(timer)
  }, [query, search])

  const hasResults = results && Object.values(results).some((arr: any) => arr?.length > 0)

  return (
    <div className="min-h-screen bg-gray-50">
      <section className="bg-gradient-to-r from-gray-700 to-gray-900 text-white py-16">
        <div className="container mx-auto px-4 text-center">
          <h1 className="text-4xl font-bold font-serif mb-6">Search MyVow</h1>
          <div className="max-w-2xl mx-auto relative">
            <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
            <Input aria-label="Search the site"
              placeholder="Search products, blog posts, events, programs..."
              className="pl-12 pr-10 py-6 text-lg bg-white text-gray-900 border-0"
              value={query}
              onChange={e => setQuery(e.target.value)}
              autoFocus
            />
            {query && (
              <button onClick={() => { setQuery(''); setResults(null) }} className="absolute right-4 top-1/2 -translate-y-1/2">
                <X className="h-5 w-5 text-gray-400" />
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="container mx-auto px-4 py-8 max-w-3xl">
        {loading && (
          <div className="text-center py-12"><Loader2 className="h-8 w-8 mx-auto animate-spin text-plum-800" /></div>
        )}

        {!loading && results && !hasResults && (
          <div className="text-center py-12 text-gray-500">
            <SearchIcon className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p className="text-lg">No results found for &ldquo;{query}&rdquo;</p>
            <p className="text-sm">Try different keywords or browse our pages</p>
          </div>
        )}

        {!loading && hasResults && (
          <div className="space-y-8">
            {results.products?.length > 0 && (
              <section>
                <h2 className="text-lg font-bold flex items-center gap-2 mb-3"><ShoppingBag className="h-5 w-5 text-plum-800" />Products</h2>
                <div className="space-y-2">
                  {results.products.map((p: any) => (
                    <Link key={p.slug} href={`/shop/${p.slug}`}>
                      <Card className="hover:shadow-md transition-shadow">
                        <CardContent className="flex items-center justify-between py-3 px-4">
                          <span className="font-medium">{p.name}</span>
                          <span className="text-plum-800 font-bold">{formatCurrency(p.price)}</span>
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {results.posts?.length > 0 && (
              <section>
                <h2 className="text-lg font-bold flex items-center gap-2 mb-3"><BookOpen className="h-5 w-5 text-blue-600" />Blog Posts</h2>
                <div className="space-y-2">
                  {results.posts.map((p: any) => (
                    <Link key={p.slug} href={`/blog/${p.slug}`}>
                      <Card className="hover:shadow-md transition-shadow">
                        <CardContent className="py-3 px-4">
                          <span className="font-medium">{p.title}</span>
                          {p.excerpt && <p className="text-sm text-gray-500 mt-1 line-clamp-1">{p.excerpt}</p>}
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {results.events?.length > 0 && (
              <section>
                <h2 className="text-lg font-bold flex items-center gap-2 mb-3"><Calendar className="h-5 w-5 text-green-600" />Events</h2>
                <div className="space-y-2">
                  {results.events.map((e: any) => (
                    <Link key={e.slug} href={`/events/${e.slug}`}>
                      <Card className="hover:shadow-md transition-shadow">
                        <CardContent className="flex items-center justify-between py-3 px-4">
                          <div>
                            <span className="font-medium">{e.title}</span>
                            {e.location && <p className="text-xs text-gray-500">{e.location}</p>}
                          </div>
                          <span className="text-sm text-gray-500">{new Date(e.startDate).toLocaleDateString()}</span>
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
