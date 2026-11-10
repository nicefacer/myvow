import Link from 'next/link'
import { ArrowLeft, Calendar, Clock, Eye, MessageSquare, Sparkles, User } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { VideoPlayer } from '@/components/blog/VideoPlayer'
import { articleText, type ArticleBody } from '@/lib/blog-articles'
import { estimateReadMinutes, isVideoPost, type DisplayPost } from '@/lib/blog-directory'
import { splitList } from '@/lib/blog-seo'

/**
 * One article from the sample library, rendered on the server.
 *
 * Server-rendered on purpose. The old /blog/[slug] page was a client
 * component that fetched the post after hydration, which meant a crawler --
 * and every answer engine that does not run JavaScript -- saw an empty page
 * with the word "Loading". The body of an article is the whole asset; it ships
 * in the HTML.
 *
 * The reading order is deliberate and is the reason these pages get quoted:
 *
 *   title -> the direct answer -> (the video, if there is one) -> the body
 *   -> the questions people actually ask -> where to go next
 *
 * The answer block is the same text that goes into the article's structured
 * data as `abstract`, so what a reader sees first and what a machine reads
 * first are the same sentence.
 */
export function SampleArticle({ post, body }: { post: DisplayPost; body: ArticleBody }) {
  const video = isVideoPost(post)
  const readMinutes = post.readMinutes || estimateReadMinutes(articleText(body.html))
  const published = new Date(post.publishedAt).toLocaleDateString('en', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

  return (
    <article className="min-h-screen bg-mv-mist-soft">
      {/* A reader on a video page wants the player immediately, not a decorative
          hero they have to scroll past to reach it. */}
      {!video && post.featuredImage && (
        <div className="relative h-56 w-full md:h-80">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={post.featuredImage} alt="" className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-mv-plum/70 to-transparent" />
        </div>
      )}

      <div className="container mx-auto max-w-3xl px-4 py-10">
        <Link
          href="/blog"
          className="mb-6 inline-flex items-center gap-2 text-sm text-mv-ink/65 hover:text-mv-plum"
        >
          <ArrowLeft className="h-4 w-4" /> Back to blog
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Badge className="bg-mv-blush text-mv-plum">{post.categories}</Badge>
          {video && (
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-mv-rose-ink">
              Watch on MyVow
            </span>
          )}
        </div>

        <h1 className="mt-3 font-serif text-3xl font-bold leading-tight text-mv-plum md:text-4xl">
          {post.title}
        </h1>

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-mv-plum/10 pb-6 text-xs text-mv-ink/65">
          <span className="flex items-center gap-1.5">
            <User className="h-3.5 w-3.5" />
            {post.author.displayName ?? 'MyVow Team'}
          </span>
          <span className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            <time dateTime={post.publishedAt}>{published}</time>
          </span>
          {!video && readMinutes > 0 && (
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              {readMinutes} min read
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5" />
            {post.views.toLocaleString()}
          </span>
          <span className="flex items-center gap-1.5">
            <MessageSquare className="h-3.5 w-3.5" />
            {post._count.comments}
          </span>
        </div>

        {video && post.youtubeId && (
          <div className="mt-8">
            <VideoPlayer youtubeId={post.youtubeId} title={post.title} poster={post.featuredImage} />
          </div>
        )}

        {/* The direct answer. First thing a reader sees, first thing an answer
            engine lifts, and the same text as the schema `abstract`. */}
        <aside className="mt-8 rounded-2xl border border-mv-rose/30 bg-white p-5 shadow-sm">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-mv-rose-ink">
            <Sparkles className="h-3.5 w-3.5" /> The short answer
          </p>
          <p className="mt-2 text-base leading-relaxed text-mv-ink/85">{body.answer}</p>
        </aside>

        <div
          className="prose prose-lg mt-8 max-w-none prose-headings:font-serif prose-headings:text-mv-plum prose-p:text-mv-ink/80 prose-a:text-mv-plum prose-strong:text-mv-plum prose-li:text-mv-ink/80 prose-blockquote:border-l-mv-rose prose-blockquote:text-mv-ink/75"
          dangerouslySetInnerHTML={{ __html: body.html }}
        />

        {body.faqs.length > 0 && (
          <section className="mt-12 border-t border-mv-plum/10 pt-8">
            <h2 className="font-serif text-2xl font-bold text-mv-plum">
              Questions people ask about this
            </h2>
            <dl className="mt-5 space-y-5">
              {body.faqs.map((faq) => (
                <div key={faq.question} className="rounded-2xl bg-white p-5 shadow-sm">
                  <dt className="font-semibold text-mv-plum">{faq.question}</dt>
                  <dd className="mt-2 leading-relaxed text-mv-ink/75">{faq.answer}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {splitList(post.tags).length > 0 && (
          <div className="mt-10 flex flex-wrap gap-2 border-t border-mv-plum/10 pt-6">
            {splitList(post.tags).map((tag) => (
              <Badge key={tag} variant="outline" className="text-mv-ink/65">
                {tag}
              </Badge>
            ))}
          </div>
        )}

        <div className="mt-10 rounded-2xl bg-mv-plum p-6 text-center text-white">
          <p className="font-serif text-xl">You do not have to work this out alone.</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-white/70">
            MyVow is built for the season you are in right now — with people, prayer and practical
            tools rather than platitudes.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link href="/register">
              <Button className="bg-mv-rose text-mv-ink hover:bg-mv-rose-soft">Get started</Button>
            </Link>
            <Link href="/blog">
              <Button variant="outline" className="border-white/30 bg-transparent text-white hover:bg-white/10">
                More from the blog
              </Button>
            </Link>
          </div>
        </div>

        <p className="mt-8 text-xs leading-relaxed text-mv-ink/65">
          MyVow publishes faith-informed support for marriages. Nothing here is therapy, legal
          advice, or a substitute for professional care. If you are in immediate danger, call your
          local emergency number.
        </p>
      </div>
    </article>
  )
}
