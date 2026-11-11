import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, CalendarDays, Clock } from 'lucide-react'
import { format } from 'date-fns'
import { prisma } from '@/lib/prisma'
import {
  AI_BLOG_CATEGORY,
  SAMPLE_AI_POSTS,
  estimateReadMinutes,
  type AiPost,
} from '@/lib/ai-blog'

export const dynamic = 'force-dynamic'

/** A published post by slug, or the matching sample when none exists. */
async function loadPost(slug: string): Promise<AiPost | null> {
  const row = await prisma.blogPost.findFirst({
    where: { slug, status: 'PUBLISHED', groupOnly: false },
    include: { author: { select: { displayName: true } } },
  })

  if (row) {
    return {
      id: row.id,
      title: row.title,
      slug: row.slug,
      excerpt: row.excerpt,
      content: row.content,
      categories: row.categories,
      tags: row.tags,
      publishedAt: (row.publishedAt ?? row.createdAt).toISOString(),
      readMinutes: estimateReadMinutes(row.content),
      author: row.author,
    }
  }

  return SAMPLE_AI_POSTS.find((p) => p.slug === slug) ?? null
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = await loadPost(slug)
  if (!post) return { title: 'Not found' }
  return { title: post.title, description: post.excerpt }
}

export default async function AiBlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = await loadPost(slug)
  if (!post) notFound()

  const categories = post.categories
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c && c !== AI_BLOG_CATEGORY)

  return (
    <article className="container mx-auto max-w-3xl px-4 py-16 md:py-20">
      <Link
        href="/blog"
        className="inline-flex items-center gap-2 text-sm text-white/70 hover:text-mv-rose"
      >
        <ArrowLeft className="h-4 w-4" /> All posts
      </Link>

      <header className="mt-8 border-b border-white/10 pb-8">
        <div className="flex flex-wrap gap-2">
          {categories.map((category) => (
            <span
              key={category}
              className="rounded-full bg-mv-rose/15 px-3 py-1 text-xs font-semibold text-mv-rose-ink"
            >
              {category}
            </span>
          ))}
        </div>

        <h1 className="mt-5 font-serif text-3xl font-bold leading-tight md:text-4xl">
          {post.title}
        </h1>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-white/70">
          <span className="flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5" />
            {format(new Date(post.publishedAt), 'd MMMM yyyy')}
          </span>
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            {post.readMinutes} min read
          </span>
          <span>
            {post.author?.displayName ?? 'MyVow Team'}
          </span>
        </div>
      </header>

      {/* Content is stored as plain text or markdown; paragraphs are blank-line separated. */}
      <div className="mt-10 space-y-5">
        {post.content
          .split(/\n{2,}/)
          .map((paragraph) => paragraph.trim())
          .filter(Boolean)
          .map((paragraph, index) => (
            <p key={index} className="text-[17px] leading-relaxed text-white/75">
              {paragraph}
            </p>
          ))}
      </div>

      <footer className="mt-14 rounded-2xl border border-white/10 bg-white/[0.03] p-7 text-center">
        <p className="font-serif text-xl font-bold">Try the model this was written about</p>
        <Link
          href="/app"
          className="mt-5 inline-block rounded-xl bg-mv-rose px-6 py-3 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
        >
          Open ChatRestore
        </Link>
      </footer>
    </article>
  )
}
