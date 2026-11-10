import Link from 'next/link'
import { CalendarDays, Clock } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { format } from 'date-fns'
import {
  AI_BLOG_CATEGORY,
  estimateReadMinutes,
  sampleAiPostsByDate,
  type AiPost,
} from '@/lib/ai-blog'

export const metadata = {
  title: 'Blog',
  description:
    'Announcements, research notes and engineering write-ups from the team building ChatRestore.',
}

export const dynamic = 'force-dynamic'

/**
 * Published posts tagged for ChatRestore, newest first. Falls back to the sample
 * announcements only when nothing has been published yet.
 */
async function loadPosts(): Promise<{ posts: AiPost[]; usingSamples: boolean }> {
  const rows = await prisma.blogPost.findMany({
    where: {
      status: 'PUBLISHED',
      groupOnly: false, // group-only articles never appear on the public site
      categories: { contains: AI_BLOG_CATEGORY },
    },
    orderBy: { publishedAt: 'desc' },
    take: 30,
    include: { author: { select: { displayName: true } } },
  })

  if (rows.length === 0) {
    return { posts: sampleAiPostsByDate(), usingSamples: true }
  }

  return {
    usingSamples: false,
    posts: rows.map((row) => ({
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
    })),
  }
}

/** The first category that is not the "ChatRestore" routing tag. */
function displayCategory(categories: string): string {
  const parts = categories
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c && c !== AI_BLOG_CATEGORY)
  return parts[0] ?? 'Announcements'
}

export default async function AiBlogPage() {
  const { posts, usingSamples } = await loadPosts()
  const [lead, ...rest] = posts

  return (
    <>
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20 md:py-24">
          <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">Blog</p>
          <h1 className="mt-4 max-w-3xl font-serif text-4xl font-bold leading-tight md:text-5xl">
            Announcements and write-ups
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/65">
            What we are building, what we decided against, and why. Written by the people doing the
            work rather than a marketing team describing it.
          </p>
        </div>
      </section>

      <section className="container mx-auto px-4 py-16">
        {usingSamples && (
          <p className="mb-10 rounded-xl border border-white/10 bg-white/[0.03] px-5 py-3.5 text-sm text-white/70">
            Showing sample announcements. Anything published from the back office with the
            &ldquo;{AI_BLOG_CATEGORY}&rdquo; category replaces these.
          </p>
        )}

        {/* Lead post */}
        {lead && (
          <Link
            href={`/blog/${lead.slug}`}
            className="group block rounded-3xl border border-white/10 bg-white/[0.03] p-8 transition-colors hover:border-mv-rose/40 md:p-12"
          >
            <span className="inline-block rounded-full bg-mv-rose/15 px-3 py-1 text-xs font-semibold text-mv-rose-ink">
              {displayCategory(lead.categories)}
            </span>
            <h2 className="mt-5 max-w-3xl font-serif text-2xl font-bold leading-snug group-hover:text-mv-rose-ink md:text-3xl">
              {lead.title}
            </h2>
            <p className="mt-4 max-w-2xl leading-relaxed text-white/60">{lead.excerpt}</p>
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-white/70">
              <span className="flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5" />
                {format(new Date(lead.publishedAt), 'd MMMM yyyy')}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                {lead.readMinutes} min read
              </span>
              <span>
                {lead.author?.displayName ?? 'MyVow Team'}
              </span>
            </div>
          </Link>
        )}

        {/* The rest */}
        <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {rest.map((post) => (
            <Link
              key={post.id}
              href={`/blog/${post.slug}`}
              className="group flex flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-7 transition-colors hover:border-mv-rose/40"
            >
              <span className="inline-block self-start rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-white/60">
                {displayCategory(post.categories)}
              </span>
              <h3 className="mt-4 font-serif text-lg font-bold leading-snug group-hover:text-mv-rose-ink">
                {post.title}
              </h3>
              <p className="mt-3 flex-1 text-sm leading-relaxed text-white/55">{post.excerpt}</p>
              <div className="mt-5 flex items-center gap-4 text-xs text-white/35">
                <span>{format(new Date(post.publishedAt), 'd MMM yyyy')}</span>
                <span>{post.readMinutes} min</span>
              </div>
            </Link>
          ))}
        </div>

        {posts.length === 0 && (
          <p className="py-20 text-center text-white/70">Nothing published yet.</p>
        )}
      </section>
    </>
  )
}
