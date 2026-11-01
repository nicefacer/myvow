/**
 * The blog library: the Video category, the on-site player, the article
 * bodies, and the structured data the pages emit.
 *
 * What these guard, in order of how badly each one bit:
 *
 * - A video post must carry a real 11-character id and must render a player
 *   that embeds the privacy-variant host. A bare youtu.be link on the page
 *   would send the reader away, which is the one thing the Video category
 *   exists to avoid.
 * - Nothing may be requested from the video host before the reader presses
 *   play, so the poster is a MyVow image source and the iframe is absent
 *   until the click.
 * - The CSP must actually allow the frame the player inserts. frame-src and
 *   the embed URL are built from one module; this pins them together.
 * - Every article in the directory needs a body, every body needs its direct
 *   answer and FAQ (that is what gets cited), and no meta description may run
 *   past what a search engine will show.
 */
import { render, screen, fireEvent } from '@testing-library/react'
import {
  BLOG_CATEGORIES,
  SAMPLE_POSTS,
  findSamplePost,
  isVideoPost,
  samplePostsByDate,
  VIDEO_ID,
} from '@/lib/blog-directory'
import { ARTICLE_BODIES, articleText, videoArticleBody } from '@/lib/blog-articles'
import { blogPostJsonLd, blogPostMetadata, splitList } from '@/lib/blog-seo'
import {
  frameSrcHostList,
  videoEmbedUrl,
  VIDEO_EMBED_ORIGIN,
} from '@/lib/security/frame-sources'
import { isLoadableImageUrl } from '@/lib/security/image-sources'
import { VideoPlayer } from '@/components/blog/VideoPlayer'

const videoPosts = SAMPLE_POSTS.filter((post) => post.categories === 'Video')
const articlePosts = SAMPLE_POSTS.filter((post) => post.categories !== 'Video')

/** The eight ids supplied with the request, in order. */
const SUPPLIED_IDS = [
  'ZA21pyBSX6M',
  'PaOGFmZ_lFs',
  '-k9hPPsoyBg',
  'xy_yPqrOwlE',
  'HWz09ChRVfw',
  'COCO6fjBHvc',
  'vI88tkHwHSQ',
  'ptuiX_eShrA',
]

describe('the Video category', () => {
  it('is offered as a filter, directly after Prayer', () => {
    expect(BLOG_CATEGORIES).toContain('Video')
    expect(BLOG_CATEGORIES.indexOf('Video')).toBe(BLOG_CATEGORIES.indexOf('Prayer') + 1)
  })

  it('holds every supplied video, each with an embeddable id', () => {
    expect(videoPosts.map((post) => post.youtubeId)).toEqual(SUPPLIED_IDS)
    for (const post of videoPosts) {
      expect(VIDEO_ID.test(post.youtubeId ?? '')).toBe(true)
      expect(isVideoPost(post)).toBe(true)
    }
  })

  it('gives every video a distinct slug that resolves, and a poster the CSP allows', () => {
    const slugs = videoPosts.map((post) => post.slug)
    expect(new Set(slugs).size).toBe(slugs.length)

    for (const post of videoPosts) {
      expect(findSamplePost(post.slug)).toBe(post)
      // The poster must come from an allowed image source -- never from the
      // video host, which would mean a request to it from the blog roll.
      expect(isLoadableImageUrl(post.featuredImage ?? '')).toBe(true)
      expect(post.featuredImage).not.toContain('ytimg')
      expect(post.featuredImage).not.toContain('youtube')
    }
  })

  it('titles every video and gives it a summary a search engine will show whole', () => {
    for (const post of videoPosts) {
      expect(post.title.trim().length).toBeGreaterThan(10)
      // A slug is forever: it must be lower-case, hyphenated, no stray punctuation.
      expect(post.slug).toMatch(/^video-[a-z0-9-]+$/)
      expect(post.videoSummary?.length ?? 0).toBeGreaterThan(40)
      expect(post.videoSummary?.length ?? 999).toBeLessThanOrEqual(160)
    }
  })

  it('leaves the articles alone: no article is treated as a video', () => {
    expect(articlePosts).toHaveLength(9)
    for (const post of articlePosts) expect(isVideoPost(post)).toBe(false)
  })

  it('keeps the roll newest-first across both kinds', () => {
    const dates = samplePostsByDate().map((post) => new Date(post.publishedAt).getTime())
    expect(dates).toEqual([...dates].sort((a, b) => b - a))
    expect(samplePostsByDate()).toHaveLength(17)
  })
})

describe('watching on MyVow', () => {
  it('builds the embed against the privacy host, inline and without suggestions', () => {
    const url = videoEmbedUrl('ZA21pyBSX6M')
    expect(url?.startsWith(`${VIDEO_EMBED_ORIGIN}/embed/ZA21pyBSX6M?`)).toBe(true)
    expect(url).toContain('playsinline=1')
    expect(url).toContain('rel=0')
    expect(url).toContain('modestbranding=1')
  })

  it('refuses an id that is not an id, rather than writing a junk frame', () => {
    expect(videoEmbedUrl('https://youtu.be/ZA21pyBSX6M')).toBeNull()
    expect(videoEmbedUrl('short')).toBeNull()
    expect(videoEmbedUrl('')).toBeNull()
  })

  it('allows exactly the frame origins the player uses, and only as frames', () => {
    const list = frameSrcHostList()
    expect(list).toContain(VIDEO_EMBED_ORIGIN)
    for (const origin of list) {
      expect(origin.startsWith('https://')).toBe(true)
      // An origin allowed to frame must not have leaked into the image list.
      expect(isLoadableImageUrl(`${origin}/a.jpg`)).toBe(false)
    }
  })

  it('loads no frame until the reader presses play, then plays in the page', () => {
    const { container } = render(
      <VideoPlayer
        youtubeId="ZA21pyBSX6M"
        title="Stop Begging Your Husband for Reconciliation"
        poster="https://images.unsplash.com/photo-1.jpg"
      />
    )

    expect(container.querySelector('iframe')).toBeNull()
    expect(screen.getByText(/Nothing loads from the video host until you press play/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Play video/i }))

    const frame = container.querySelector('iframe')
    expect(frame).not.toBeNull()
    expect(frame?.getAttribute('src')?.startsWith(`${VIDEO_EMBED_ORIGIN}/embed/ZA21pyBSX6M`)).toBe(true)
    expect(frame?.getAttribute('allow')).not.toContain('camera')
    expect(frame?.getAttribute('allow')).not.toContain('microphone')
  })

  it('shows the poster with no play control for an unusable id', () => {
    render(<VideoPlayer youtubeId="not-an-id" title="Broken" poster={null} />)
    expect(screen.queryByRole('button', { name: /Play video/i })).toBeNull()
    expect(screen.getByText(/unavailable/i)).toBeInTheDocument()
  })
})

describe('the article bodies', () => {
  it('writes one for every article in the directory, and none for a slug that is gone', () => {
    for (const post of articlePosts) {
      expect(ARTICLE_BODIES[post.slug]).toBeDefined()
    }
    expect(Object.keys(ARTICLE_BODIES).sort()).toEqual(articlePosts.map((p) => p.slug).sort())
  })

  it.each(Object.entries(ARTICLE_BODIES))('%s is a full article, answer first', (_slug, body) => {
    const words = articleText(body.html).split(' ').length
    expect(words).toBeGreaterThanOrEqual(400)
    expect(words).toBeLessThanOrEqual(700)

    // The block an answer engine lifts: one short, self-contained paragraph.
    const answerWords = body.answer.split(/\s+/).length
    expect(answerWords).toBeGreaterThanOrEqual(35)
    expect(answerWords).toBeLessThanOrEqual(80)

    // What a search engine will actually display.
    expect(body.metaDescription.length).toBeLessThanOrEqual(160)
    expect(body.focusKeyword.length).toBeGreaterThan(0)

    // Structure: real headings, and the questions people type.
    expect(body.html).toContain('<h2>')
    expect(body.faqs.length).toBeGreaterThanOrEqual(3)
    for (const faq of body.faqs) {
      expect(faq.question.endsWith('?')).toBe(true)
      expect(faq.answer.split(/\s+/).length).toBeGreaterThanOrEqual(25)
    }
  })

  it('carries no script, no iframe and no inline style into the rendered body', () => {
    for (const body of Object.values(ARTICLE_BODIES)) {
      expect(body.html).not.toMatch(/<script|<iframe|on[a-z]+=|style=/i)
    }
  })

  it('says the safety line where the subject needs it', () => {
    for (const slug of [
      'first-hour-after-you-find-out',
      'boundaries-are-not-punishment',
      'staying-is-not-settling',
    ]) {
      expect(ARTICLE_BODIES[slug].html).toContain('1-800-799-7233')
    }
  })

  it('gives a video page a short honest body and a working player note', () => {
    const video = videoPosts[0]
    const body = videoArticleBody(video)
    expect(body.answer).toContain(video.title)
    // The summary written beside the video is the page's own description.
    expect(body.metaDescription).toBe(video.videoSummary)
    expect(body.metaDescription.length).toBeLessThanOrEqual(160)
    for (const slug of video.relatedSlugs ?? []) {
      expect(body.html).toContain(`/blog/${slug}`)
    }
    expect(body.faqs.length).toBeGreaterThanOrEqual(2)
  })
})

describe('structured data', () => {
  const post = findSamplePost('the-repair-attempt')!
  const body = ARTICLE_BODIES['the-repair-attempt']

  it('describes an article as a BlogPosting with its answer, breadcrumb and FAQ', () => {
    const graph = blogPostJsonLd(post, body) as any
    const types = graph['@graph'].map((node: any) => node['@type'])

    expect(graph['@context']).toBe('https://schema.org')
    expect(types).toContain('BlogPosting')
    expect(types).toContain('BreadcrumbList')
    expect(types).toContain('FAQPage')

    const article = graph['@graph'][0]
    expect(article.headline).toBe(post.title)
    expect(article.abstract).toBe(body.answer)
    expect(article.datePublished).toBe(post.publishedAt)
    expect(article.author.name).toBe(post.author.displayName)
    expect(article.url).toContain('/blog/the-repair-attempt')

    const faq = graph['@graph'].find((node: any) => node['@type'] === 'FAQPage')
    expect(faq.mainEntity).toHaveLength(body.faqs.length)
    expect(faq.mainEntity[0].acceptedAnswer.text).toBe(body.faqs[0].answer)
  })

  it('describes a video page as a VideoObject that is watchable here', () => {
    const videoPost = videoPosts[0]
    const graph = blogPostJsonLd(videoPost, videoArticleBody(videoPost)) as any
    const node = graph['@graph'][0]

    expect(node['@type']).toBe('VideoObject')
    expect(node.uploadDate).toBe(videoPost.publishedAt)
    expect(node.embedUrl).toContain(videoPost.youtubeId)
    expect(node.thumbnailUrl).toBe(videoPost.featuredImage)
  })

  it('gives every page its own canonical, title and description', () => {
    const meta = blogPostMetadata(post, body) as any
    expect(meta.alternates.canonical).toContain('/blog/the-repair-attempt')
    expect(meta.title).toBe(`${post.title} | MyVow`)
    expect(meta.description).toBe(body.metaDescription)
    expect(meta.openGraph.type).toBe('article')
    expect(meta.keywords).toEqual([...splitList(post.categories), ...splitList(post.tags)])
  })

  it('marks a video page card as a player', () => {
    const videoPost = videoPosts[0]
    const meta = blogPostMetadata(videoPost, videoArticleBody(videoPost)) as any
    expect(meta.twitter.card).toBe('player')
  })
})
