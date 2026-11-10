'use client'

import { useState, useEffect } from 'react'

import Image from 'next/image'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useSession } from 'next-auth/react'
import { Calendar, User, Eye, MessageSquare, ArrowLeft, Share2, Heart } from 'lucide-react'

/**
 * One published post, read from /api/blog/[slug] in the browser.
 *
 * This was /blog/[slug]/page.tsx itself. It is now a child of that page,
 * which is a server component: the server decides whether a slug is a live
 * database post or one of the sample articles, renders the sample ones in
 * HTML (crawlable, with structured data), and mounts this reader for real
 * posts -- where the view counter, the comment list and the signed-in
 * comment box all need the client.
 */
export function LivePostReader({ slug }: { slug: string }) {
  const { data: session } = useSession()
  const [post, setPost] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [comment, setComment] = useState('')

  useEffect(() => {
    fetch(`/api/blog/${slug}`)
      .then(r => r.json())
      .then(data => setPost(data.post))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [slug])

  if (loading) return <div className="container mx-auto px-4 py-16 text-center">Loading...</div>
  if (!post) return <div className="container mx-auto px-4 py-16 text-center"><h2 className="text-2xl font-bold">Post Not Found</h2><Link href="/blog"><Button className="mt-4">Back to Blog</Button></Link></div>

  return (
    <article className="min-h-screen">
      {/* Header */}
      {post.featuredImage && (
        <div className="h-64 md:h-96 relative">
          <Image src={post.featuredImage} alt={post.title} fill className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
        </div>
      )}

      <div className="container mx-auto px-4 py-8 max-w-3xl">
        <Link href="/blog" className="inline-flex items-center gap-2 text-gray-600 hover:text-plum-800 mb-6 text-sm">
          <ArrowLeft className="h-4 w-4" /> Back to Blog
        </Link>

        {post.category && <Badge className="mb-3">{post.category}</Badge>}
        <h1 className="text-3xl md:text-4xl font-bold font-serif mb-4">{post.title}</h1>

        <div className="flex items-center gap-4 text-sm text-gray-500 mb-8 pb-8 border-b">
          <div className="flex items-center gap-2">
            {post.author.avatar ? (
              <Image src={post.author.avatar} alt="" width={32} height={32} className="rounded-full" />
            ) : (
              <div className="w-8 h-8 rounded-full bg-rose-100 flex items-center justify-center"><User className="h-4 w-4 text-plum-800" /></div>
            )}
            <span>{post.author?.displayName ?? 'MyVow Team'}</span>
          </div>
          <span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{new Date(post.publishedAt).toLocaleDateString('en', { month: 'long', day: 'numeric', year: 'numeric' })}</span>
          <span className="flex items-center gap-1"><Eye className="h-3 w-3" />{post.views} views</span>
        </div>

        {/* Content */}
        <div className="prose prose-lg max-w-none prose-headings:font-serif prose-a:text-plum-800" dangerouslySetInnerHTML={{ __html: post.content }} />

        {/* Tags */}
        {post.tags?.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-8 pt-6 border-t">
            {post.tags.map((tag: string) => <Badge key={tag} variant="outline">{tag}</Badge>)}
          </div>
        )}

        {/* Share */}
        <div className="flex gap-3 mt-6 pt-6 border-t">
          <Button variant="outline" size="sm" className="gap-2"><Share2 className="h-4 w-4" />Share</Button>
          <Button variant="outline" size="sm" className="gap-2"><Heart className="h-4 w-4" />Like</Button>
        </div>

        {/* Comments */}
        <section className="mt-12">
          <h3 className="text-xl font-bold mb-6 flex items-center gap-2">
            <MessageSquare className="h-5 w-5" /> Comments ({post.comments?.length ?? 0})
          </h3>

          {session && (
            <div className="mb-8">
              <Textarea aria-label="Your comment"
                placeholder="Share your thoughts..."
                value={comment}
                onChange={e => setComment(e.target.value)}
                rows={3}
              />
              <Button className="mt-2" disabled={!comment.trim()}>Post Comment</Button>
            </div>
          )}

          <div className="space-y-4">
            {post.comments?.map((c: any) => (
              <div key={c.id} className="border rounded-lg p-4">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center">
                    <User className="h-4 w-4 text-gray-500" />
                  </div>
                  <span className="font-medium text-sm">{c.authorName ?? 'Member'}</span>
                  <span className="text-xs text-gray-500">{new Date(c.createdAt).toLocaleDateString()}</span>
                </div>
                <p className="text-sm text-gray-600">{c.content}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </article>
  )
}
