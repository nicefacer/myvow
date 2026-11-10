import Link from 'next/link'
import { BookOpen, Clock, ArrowRight, User } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { samplePostsByDate, estimateReadMinutes, type DisplayPost } from '@/lib/blog-directory'

/**
 * Latest blog posts for the homepage.
 *
 * Reads published posts from the database and falls back to the sample set
 * while nothing has been written — the same contract the /blog page uses, so
 * the two never disagree.
 */

const CATEGORY_STYLE: Record<string, string> = {
  Devotional: 'bg-plum-100 text-plum-800',
  Marriage: 'bg-rose-100 text-rose-700',
  Restoration: 'bg-rose-200 text-plum-900',
  Testimony: 'bg-leaf-100 text-leaf-700',
  Boundaries: 'bg-plum-100 text-plum-700',
  Prayer: 'bg-mv-mist text-mv-plum',
  Video: 'bg-mv-plum text-white',
}

export async function LatestPosts({ limit = 3 }: { limit?: number }) {
  let posts: DisplayPost[] = []
  let usingSamples = false

  try {
    const live = await prisma.blogPost.findMany({
      where: { status: 'PUBLISHED', groupOnly: false },
      orderBy: { publishedAt: 'desc' },
      take: limit,
      include: {
        author: { select: { displayName: true, avatar: true } },
        _count: { select: { comments: true } },
      },
    })

    if (live.length > 0) {
      posts = live.map((post) => ({
        id: post.id,
        title: post.title,
        slug: post.slug,
        excerpt: post.excerpt,
        featuredImage: post.featuredImage,
        categories: post.categories,
        tags: post.tags,
        publishedAt: (post.publishedAt ?? post.createdAt).toISOString(),
        views: post.views,
        readMinutes: estimateReadMinutes(post.content ?? post.excerpt),
        author: post.author,
        _count: post._count,
      }))
    } else {
      posts = samplePostsByDate().slice(0, limit)
      usingSamples = true
    }
  } catch {
    // Database unavailable — still show something rather than a blank band.
    posts = samplePostsByDate().slice(0, limit)
    usingSamples = true
  }

  return (
    <section id="blog" className="py-24 bg-white border-t border-mv-plum/10">
      <div className="container px-4">
        <div className="text-center max-w-3xl mx-auto mb-14">
          <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
            From the blog
          </span>
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-mv-plum mt-3 mb-4 leading-tight">
            Words for the middle of it.
          </h2>
          <p className="text-mv-ink/70 text-lg">
            Devotionals, practical tools, and honest stories — written for the season you are
            actually in, not the one you wish you were.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3 max-w-6xl mx-auto">
          {posts.map((post) => (
            <article
              key={post.id}
              className="rounded-3xl border border-mv-plum/10 bg-white overflow-hidden flex flex-col hover:border-mv-rose/50 hover:shadow-xl hover:shadow-mv-plum/5 transition-all"
            >
              <Link href={`/blog/${post.slug}`} className="block">
                <div className="h-44 bg-mv-blush relative overflow-hidden">
                  {post.featuredImage ? (
                    // alt is the post title, not "": this image is its link's
                    // only content, so an empty alt left the link unnamed for
                    // a screen reader and unindexable for image search.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={post.featuredImage}
                      alt={post.title}
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="flex items-center justify-center h-full">
                      <BookOpen className="h-10 w-10 text-mv-plum/25" />
                    </div>
                  )}
                  {post.categories && (
                    <span
                      className={`absolute top-3 left-3 text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
                        CATEGORY_STYLE[post.categories] ?? 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {post.categories}
                    </span>
                  )}
                </div>
              </Link>

              <div className="p-6 flex flex-col flex-1">
                <Link href={`/blog/${post.slug}`}>
                  <h3 className="font-semibold text-lg text-mv-plum leading-snug hover:text-mv-rose-ink transition-colors line-clamp-2">
                    {post.title}
                  </h3>
                </Link>

                <p className="text-sm text-mv-ink/70 leading-relaxed line-clamp-3 mt-2 flex-1">
                  {post.excerpt}
                </p>

                <div className="flex items-center justify-between text-xs text-mv-ink/65 mt-5 pt-4 border-t border-mv-plum/10">
                  <span className="flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" />
                    {post.author?.displayName ?? 'MyVow Team'}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {post.readMinutes} min
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>

        <div className="text-center mt-12">
          <Link
            href="/blog"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-plum text-white px-7 py-4 text-base font-semibold hover:bg-mv-plum-soft transition min-h-[48px]"
          >
            Read the blog
            <ArrowRight className="w-4 h-4" />
          </Link>

          {usingSamples && (
            <p className="text-xs text-mv-ink/65 mt-4">
              Showing sample posts until the first ones are published.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
