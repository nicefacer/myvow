'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BookOpen, Search, Calendar, User, MessageSquare, Eye } from 'lucide-react'

interface Post {
  id: string; title: string; slug: string; excerpt?: string
  category?: string; tags: string[]; featuredImage?: string
  publishedAt: string; views: number
  author: { firstName: string; lastName: string; avatar?: string }
  _count: { comments: number }
}

const CATEGORIES = ['All', 'Devotional', 'Marriage', 'Family', 'Testimony', 'Ministry', 'Youth']

export default function BlogPage() {
  const [posts, setPosts] = useState<Post[]>([])
  const [loading, setLoading] = useState(true)
  const [category, setCategory] = useState<string>()
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page) })
    if (category) params.set('category', category)
    fetch(`/api/blog?${params}`)
      .then(r => r.json())
      .then(data => { setPosts(data.posts); setTotalPages(data.totalPages) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [category, page])

  return (
    <div className="min-h-screen bg-gray-50">
      <section className="bg-gradient-to-r from-gray-800 to-gray-900 text-white py-16">
        <div className="container mx-auto px-4 text-center">
          <BookOpen className="h-10 w-10 mx-auto mb-4" />
          <h1 className="text-4xl font-bold font-serif mb-4">MyVow Blog</h1>
          <p className="text-gray-300 max-w-2xl mx-auto">Faith-filled articles, devotionals, testimonies, and ministry updates.</p>
        </div>
      </section>

      <div className="container mx-auto px-4 py-8">
        <div className="flex gap-2 flex-wrap mb-8">
          {CATEGORIES.map(c => (
            <Button
              key={c} size="sm"
              variant={category === (c === 'All' ? undefined : c) ? 'default' : 'outline'}
              onClick={() => { setCategory(c === 'All' ? undefined : c); setPage(1) }}
            >
              {c}
            </Button>
          ))}
        </div>

        {loading ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Card key={i} className="animate-pulse"><div className="h-48 bg-gray-200 rounded-t-lg" /><CardContent className="pt-4 space-y-2"><div className="h-5 bg-gray-200 rounded w-3/4" /><div className="h-4 bg-gray-200 rounded" /><div className="h-3 bg-gray-200 rounded w-1/2" /></CardContent></Card>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="text-center py-20 text-gray-500">
            <BookOpen className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p className="text-lg">No blog posts yet</p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {posts.map(post => (
              <Card key={post.id} className="overflow-hidden hover:shadow-lg transition-shadow">
                <Link href={`/blog/${post.slug}`}>
                  <div className="h-48 bg-gradient-to-br from-rose-100 to-blue-100 relative">
                    {post.featuredImage ? (
                      <Image src={post.featuredImage} alt={post.title} fill className="object-cover" />
                    ) : (
                      <div className="flex items-center justify-center h-full"><BookOpen className="h-12 w-12 text-gray-400" /></div>
                    )}
                    {post.category && <Badge className="absolute top-3 left-3">{post.category}</Badge>}
                  </div>
                </Link>
                <CardContent className="pt-4 space-y-2">
                  <Link href={`/blog/${post.slug}`}>
                    <h3 className="text-lg font-bold hover:text-plum-800 transition-colors line-clamp-2">{post.title}</h3>
                  </Link>
                  {post.excerpt && <p className="text-sm text-gray-600 line-clamp-2">{post.excerpt}</p>}
                  <div className="flex items-center justify-between text-xs text-gray-500 pt-2">
                    <div className="flex items-center gap-2">
                      <User className="h-3 w-3" />
                      <span>{post.author.firstName} {post.author.lastName}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1"><Eye className="h-3 w-3" />{post.views}</span>
                      <span className="flex items-center gap-1"><MessageSquare className="h-3 w-3" />{post._count.comments}</span>
                    </div>
                  </div>
                  <p className="text-xs text-gray-400">
                    <Calendar className="h-3 w-3 inline mr-1" />
                    {new Date(post.publishedAt).toLocaleDateString('en', { month: 'long', day: 'numeric', year: 'numeric' })}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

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
