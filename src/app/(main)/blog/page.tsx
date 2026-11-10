'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { BookOpen, Calendar, User, MessageSquare, Eye, Clock, Play } from 'lucide-react'
import {
  samplePostsByDate,
  BLOG_CATEGORIES,
  estimateReadMinutes,
  isVideoPost,
  type DisplayPost,
} from '@/lib/blog-directory'

const CATEGORY_STYLE: Record<string, string> = {
  Devotional: 'bg-plum-100 text-plum-800',
  Marriage: 'bg-rose-100 text-rose-700',
  Restoration: 'bg-rose-200 text-plum-900',
  Testimony: 'bg-leaf-100 text-leaf-700',
  Boundaries: 'bg-plum-100 text-plum-700',
  Prayer: 'bg-mv-mist text-mv-plum',
  Video: 'bg-mv-plum text-white',
}

const PAGE_SIZE = 6

export default function BlogPage() {
  const [posts, setPosts] = useState<DisplayPost[]>([])
  const [loading, setLoading] = useState(true)
  const [category, setCategory] = useState<string>()
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  // True while showing stand-in posts because nothing is published yet.
  const [usingSamples, setUsingSamples] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)

    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) })
    if (category) params.set('category', category)

    const fallback = () => {
      const all = samplePostsByDate().filter((p) => !category || p.categories === category)
      const start = (page - 1) * PAGE_SIZE
      setPosts(all.slice(start, start + PAGE_SIZE))
      setTotalPages(Math.max(1, Math.ceil(all.length / PAGE_SIZE)))
      setUsingSamples(true)
    }

    fetch(`/api/blog?${params}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return
        const live = data.posts ?? []

        if (live.length > 0) {
          setPosts(
            live.map((post: any) => ({
              ...post,
              readMinutes: post.readMinutes ?? estimateReadMinutes(post.excerpt ?? ''),
            }))
          )
          setTotalPages(data.totalPages ?? 1)
          setUsingSamples(false)
        } else {
          // Nothing published yet — real posts replace these as soon as they exist.
          fallback()
        }
      })
      .catch(() => {
        if (!cancelled) fallback()
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [category, page])

  return (
    <div className="min-h-screen bg-mv-mist-soft">
      <section className="mv-gradient-hero text-white py-16">
        <div className="container mx-auto px-4 text-center">
          <BookOpen className="h-10 w-10 mx-auto mb-4 text-mv-rose-soft" />
          <h1 className="text-4xl font-bold font-serif mb-4">MyVow Blog</h1>
          <p className="text-white/75 max-w-2xl mx-auto">
            Devotionals, practical tools, video teaching and honest stories from couples in the
            middle of it. Every video plays here on MyVow.
          </p>
        </div>
      </section>

      <div className="container mx-auto px-4 py-8">
        <div className="flex gap-2 flex-wrap mb-8">
          {BLOG_CATEGORIES.map((c) => {
            const value = c === 'All' ? undefined : c
            return (
              <Button
                key={c}
                size="sm"
                variant={category === value ? 'default' : 'outline'}
                onClick={() => {
                  setCategory(value)
                  setPage(1)
                }}
              >
                {c}
              </Button>
            )
          })}
        </div>

        {usingSamples && !loading && posts.length > 0 && (
          <p className="text-xs text-mv-ink/65 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 mb-6">
            Showing sample posts — nothing has been published yet. Real posts replace these as soon
            as they are written in the admin panel.
          </p>
        )}

        {loading ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Card key={i} className="animate-pulse">
                <div className="h-48 bg-gray-200 rounded-t-lg" />
                <CardContent className="pt-4 space-y-2">
                  <div className="h-5 bg-gray-200 rounded w-3/4" />
                  <div className="h-4 bg-gray-200 rounded" />
                  <div className="h-3 bg-gray-200 rounded w-1/2" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="text-center py-20 text-mv-ink/65">
            <BookOpen className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p className="text-lg">No posts in this category yet</p>
            <p className="text-sm">Try another category, or check back soon.</p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {posts.map((post) => {
              const video = isVideoPost(post)
              return (
              <Card
                key={post.id}
                className="overflow-hidden border-mv-plum/10 hover:border-mv-rose/40 hover:shadow-lg transition-all flex flex-col"
              >
                <Link href={`/blog/${post.slug}`}>
                  <div className="h-48 bg-mv-blush relative overflow-hidden">
                    {post.featuredImage ? (
                      // alt is the post title, not "". This image is the only
                      // thing inside its link, so an empty alt left the link
                      // with no accessible name -- a screen reader announced
                      // "link" and nothing else -- and gave Google Images no
                      // reason to surface an article's artwork.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={post.featuredImage}
                        alt={post.title}
                        className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="flex items-center justify-center h-full">
                        {video ? (
                          <Play className="h-12 w-12 text-mv-plum/25" />
                        ) : (
                          <BookOpen className="h-12 w-12 text-mv-plum/25" />
                        )}
                      </div>
                    )}
                    {/* A video card says so before it is clicked: the play mark
                        sets the expectation that the next page is a watch page,
                        and the video itself still plays on MyVow. */}
                    {video && (
                      <span className="absolute inset-0 flex items-center justify-center bg-mv-plum/35 transition-colors hover:bg-mv-plum/20">
                        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-mv-rose/95 shadow-lg">
                          <Play className="ml-0.5 h-6 w-6 text-mv-plum" fill="currentColor" />
                        </span>
                      </span>
                    )}
                    {post.categories && (
                      <Badge
                        className={`absolute top-3 left-3 ${
                          CATEGORY_STYLE[post.categories] ?? 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {post.categories}
                      </Badge>
                    )}
                  </div>
                </Link>

                <CardContent className="pt-4 space-y-2 flex flex-col flex-1">
                  <Link href={`/blog/${post.slug}`}>
                    <h2 className="text-lg font-bold text-mv-plum hover:text-mv-rose-ink transition-colors line-clamp-2">
                      {post.title}
                    </h2>
                  </Link>

                  {post.excerpt && (
                    <p className="text-sm text-mv-ink/70 line-clamp-3 flex-1">{post.excerpt}</p>
                  )}

                  <div className="flex items-center justify-between text-xs text-mv-ink/65 pt-2">
                    <span className="flex items-center gap-1.5">
                      <User className="h-3 w-3" />
                      {post.author?.displayName ?? 'MyVow Team'}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1">
                        <Eye className="h-3 w-3" />
                        {post.views.toLocaleString()}
                      </span>
                      <span className="flex items-center gap-1">
                        <MessageSquare className="h-3 w-3" />
                        {post._count.comments}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-mv-ink/65 flex items-center gap-3">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {new Date(post.publishedAt).toLocaleDateString('en', {
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </span>
                    {video ? (
                      <span className="flex items-center gap-1 font-medium text-mv-rose-ink">
                        <Play className="h-3 w-3" fill="currentColor" />
                        Watch here
                      </span>
                    ) : (
                      post.readMinutes > 0 && (
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {post.readMinutes} min read
                        </span>
                      )
                    )}
                  </p>
                </CardContent>
              </Card>
              )
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex justify-center gap-2 mt-10">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span className="flex items-center px-4 text-sm text-mv-ink/65">
              Page {page} of {totalPages}
            </span>
            <Button
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
