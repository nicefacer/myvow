/**
 * Sample blog posts.
 *
 * The BlogPost model is real and /api/blog reads it — this module only
 * supplies stand-in content so the blog roll and the homepage section are not
 * empty before anything has been published. Real posts always take precedence:
 * the fallback is used only when the query returns none.
 *
 * Field names mirror prisma/schema.prisma (`categories`, `tags` and
 * `publishedAt`), so swapping a sample for a real row needs no translation.
 * Note that `categories` and `tags` are plain strings on the model, not
 * arrays — comma separated by convention.
 *
 * Dates are offsets from today so the roll always reads as recently updated.
 */

export interface DisplayPost {
  id: string
  title: string
  slug: string
  excerpt: string
  featuredImage: string | null
  categories: string
  tags: string
  publishedAt: string
  views: number
  readMinutes: number
  /** Public pen name only -- a byline never reads the sealed first/last name. */
  author: { displayName: string | null; avatar: string | null }
  _count: { comments: number }
  /**
   * An 11-character video id, set only on a post in the Video category. The
   * reader watches it on the MyVow page: the id is handed to a click-to-play
   * player (src/components/blog/VideoPlayer.tsx) that embeds the privacy
   * variant of the host player, and nothing is requested from the video host
   * until the reader presses play.
   */
  youtubeId?: string | null
  /** Articles cross-linked from a video page. Slugs of other posts. */
  relatedSlugs?: string[]
}

/** Categories offered as filters. Kept in step with the samples below. */
export const BLOG_CATEGORIES = [
  'All',
  'Devotional',
  'Marriage',
  'Restoration',
  'Testimony',
  'Boundaries',
  'Prayer',
  'Video',
] as const

function daysAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  date.setHours(9, 0, 0, 0)
  return date.toISOString()
}

const ARTICLE_POSTS: DisplayPost[] = [
  {
    id: 'post-1',
    title: 'When Staying Is Not the Same as Settling',
    slug: 'staying-is-not-settling',
    excerpt:
      'There is a difference between a woman who stays because she is afraid to leave and one who stays because she has decided to fight for something. This is how to tell which one you are.',
    featuredImage:
      'https://images.unsplash.com/photo-1516585427167-9f4af9627e6c?auto=format&fit=crop&q=80&w=1200',
    categories: 'Restoration',
    tags: 'decision,courage,covenant',
    publishedAt: daysAgo(2),
    views: 1842,
    readMinutes: 7,
    author: { displayName: 'Sarah Jenkins', avatar: null },
    _count: { comments: 34 },
  },
  {
    id: 'post-2',
    title: 'Five Sentences That End an Argument Before It Starts',
    slug: 'five-sentences-end-argument',
    excerpt:
      'Most fights are not about the thing being fought over. These five openers interrupt the escalation early, without either of you having to be the one who loses.',
    featuredImage:
      'https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&q=80&w=1200',
    categories: 'Marriage',
    tags: 'communication,conflict,practical',
    publishedAt: daysAgo(6),
    views: 3120,
    readMinutes: 5,
    author: { displayName: 'Michael Owens', avatar: null },
    _count: { comments: 58 },
  },
  {
    id: 'post-3',
    title: 'A Prayer for the Woman Awake at 3am',
    slug: 'prayer-for-3am',
    excerpt:
      'For the nights when the house is quiet and your mind is not. A short prayer to hold onto when you have run out of your own words.',
    featuredImage:
      'https://images.unsplash.com/photo-1499209974431-9dddcece7f88?auto=format&fit=crop&q=80&w=1200',
    categories: 'Prayer',
    tags: 'prayer,night,comfort',
    publishedAt: daysAgo(9),
    views: 5406,
    readMinutes: 3,
    author: { displayName: 'Grace Abiodun', avatar: null },
    _count: { comments: 112 },
  },
  {
    id: 'post-4',
    title: 'Boundaries Are Not Punishment',
    slug: 'boundaries-are-not-punishment',
    excerpt:
      'A boundary protects the marriage. A punishment protects your pride. They can look identical from the outside — here is how to check your own motive before you draw the line.',
    featuredImage:
      'https://images.unsplash.com/photo-1508672019048-805c876b67e2?auto=format&fit=crop&q=80&w=1200',
    categories: 'Boundaries',
    tags: 'boundaries,safety,self-respect',
    publishedAt: daysAgo(14),
    views: 2287,
    readMinutes: 8,
    author: { displayName: 'Grace Abiodun', avatar: null },
    _count: { comments: 41 },
  },
  {
    id: 'post-5',
    title: 'We Were Separated for Eight Months. Here Is What Brought Us Back.',
    slug: 'separated-eight-months',
    excerpt:
      'A couple from our community tells the unvarnished version — including the parts where it nearly did not work, and the week everything turned.',
    featuredImage:
      'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&q=80&w=1200',
    categories: 'Testimony',
    tags: 'testimony,separation,reconciliation',
    publishedAt: daysAgo(19),
    views: 7930,
    readMinutes: 11,
    author: { displayName: 'Emma Hart', avatar: null },
    _count: { comments: 203 },
  },
  {
    id: 'post-6',
    title: 'Proverbs 24:3 — Built, Established, Filled',
    slug: 'proverbs-24-3-devotional',
    excerpt:
      'Three verbs, three seasons of a marriage. A short devotional on why the order matters, and what happens when we try to skip to the third.',
    featuredImage:
      'https://images.unsplash.com/photo-1504052434569-70ad5836ab65?auto=format&fit=crop&q=80&w=1200',
    categories: 'Devotional',
    tags: 'scripture,proverbs,foundations',
    publishedAt: daysAgo(23),
    views: 1654,
    readMinutes: 4,
    author: { displayName: 'Michael Owens', avatar: null },
    _count: { comments: 27 },
  },
  {
    id: 'post-7',
    title: 'What to Do in the First Hour After You Find Out',
    slug: 'first-hour-after-you-find-out',
    excerpt:
      'The first hour after a betrayal is discovered shapes the next six months. A calm, practical list for a moment when nothing feels calm or practical.',
    featuredImage:
      'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=1200',
    categories: 'Restoration',
    tags: 'crisis,betrayal,first-steps',
    publishedAt: daysAgo(28),
    views: 6218,
    readMinutes: 9,
    author: { displayName: 'Sarah Jenkins', avatar: null },
    _count: { comments: 89 },
  },
  {
    id: 'post-8',
    title: 'Praying for a Husband Who Will Not Pray With You',
    slug: 'praying-alone',
    excerpt:
      'On carrying the spiritual weight of a marriage by yourself for a season — without resentment hardening into contempt.',
    featuredImage:
      'https://images.unsplash.com/photo-1438032005730-c779502df39b?auto=format&fit=crop&q=80&w=1200',
    categories: 'Prayer',
    tags: 'prayer,patience,unequal',
    publishedAt: daysAgo(34),
    views: 4471,
    readMinutes: 6,
    author: { displayName: 'Grace Abiodun', avatar: null },
    _count: { comments: 76 },
  },
  {
    id: 'post-9',
    title: 'The Repair Attempt: The Smallest Move That Saves a Marriage',
    slug: 'the-repair-attempt',
    excerpt:
      'In the research on marital conflict, one small move keeps separating the couples who recover from the ones who do not: whether a repair attempt lands. Here is how to make one, and how to receive one.',
    featuredImage:
      'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=1200',
    categories: 'Marriage',
    tags: 'repair,research,practical',
    publishedAt: daysAgo(41),
    views: 2905,
    readMinutes: 7,
    author: { displayName: 'Samantha Lee', avatar: null },
    _count: { comments: 52 },
  },
]

/**
 * The video library -- the Video category on /blog.
 *
 * Each entry is a MyVow video, watched on MyVow: the page embeds a
 * click-to-play player and the reader never has to leave for a video site or
 * hold an account there. See src/components/blog/VideoPlayer.tsx for the
 * player and src/lib/security/frame-sources.ts for the one frame origin the
 * CSP allows.
 *
 * TWO THINGS TO EDIT WHEN THE REAL METADATA IS TO HAND:
 *
 * 1. `title` and `excerpt` below are editorial placeholders. The videos could
 *    not be read from the build environment (the video host is outside the
 *    allowed network), so these are our own topic labels rather than the
 *    titles as published. Replace them with the real ones -- the title is
 *    what search engines and answer engines index, and the slug should be
 *    updated with it.
 * 2. `poster` reuses an image from the existing library so nothing renders
 *    broken. A still from the video itself is better, and should be served
 *    from MyVow's own media (not from the video host, which would mean a
 *    request to that host on every page view of the blog roll).
 *
 * The id itself is the one piece of real data here, taken from the share
 * links supplied with the request.
 */
interface VideoSeed {
  youtubeId: string
  title: string
  slug: string
  excerpt: string
  tags: string
  poster: string
  daysAgo: number
  views: number
  comments: number
  author: string
  relatedSlugs: string[]
}

const VIDEO_SEEDS: VideoSeed[] = [
  {
    youtubeId: 'ZA21pyBSX6M',
    title: 'Rebuilding Trust After Betrayal',
    slug: 'video-rebuilding-trust-after-betrayal',
    excerpt:
      'A full teaching session on what rebuilding trust actually asks of both people. Plays here on MyVow — no account, no sign-in, no recommended feed afterwards.',
    tags: 'video,trust,betrayal,restoration',
    poster:
      'https://images.unsplash.com/photo-1516585427167-9f4af9627e6c?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 4,
    views: 2140,
    comments: 18,
    author: 'MyVow Team',
    relatedSlugs: ['first-hour-after-you-find-out', 'boundaries-are-not-punishment'],
  },
  {
    youtubeId: 'PaOGFmZ_lFs',
    title: 'Praying for Your Marriage When You Are Praying Alone',
    slug: 'video-praying-for-your-marriage-alone',
    excerpt:
      'For the season when one of you is carrying the prayer life of the marriage. Watch the full session on this page.',
    tags: 'video,prayer,perseverance',
    poster:
      'https://images.unsplash.com/photo-1499209974431-9dddcece7f88?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 8,
    views: 1760,
    comments: 24,
    author: 'MyVow Team',
    relatedSlugs: ['praying-alone', 'prayer-for-3am'],
  },
  {
    youtubeId: '-k9hPPsoyBg',
    title: 'Talking About the Hard Thing Without Contempt',
    slug: 'video-talking-without-contempt',
    excerpt:
      'The difference between a hard conversation and a damaging one, in full. Streams here on MyVow.',
    tags: 'video,communication,conflict',
    poster:
      'https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 12,
    views: 1395,
    comments: 11,
    author: 'MyVow Team',
    relatedSlugs: ['five-sentences-end-argument', 'the-repair-attempt'],
  },
  {
    youtubeId: 'xy_yPqrOwlE',
    title: 'Forgiveness Is Not Amnesia',
    slug: 'video-forgiveness-is-not-amnesia',
    excerpt:
      'Forgiving does not mean forgetting, and it does not mean no conditions. The full teaching, on this page.',
    tags: 'video,forgiveness,boundaries',
    poster:
      'https://images.unsplash.com/photo-1508672019048-805c876b67e2?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 16,
    views: 2015,
    comments: 29,
    author: 'MyVow Team',
    relatedSlugs: ['boundaries-are-not-punishment', 'staying-is-not-settling'],
  },
  {
    youtubeId: 'HWz09ChRVfw',
    title: 'Covenant, Not Contract',
    slug: 'video-covenant-not-contract',
    excerpt:
      'Why the difference between a covenant and a contract changes what you do on the worst week of your marriage.',
    tags: 'video,covenant,devotional',
    poster:
      'https://images.unsplash.com/photo-1504052434569-70ad5836ab65?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 20,
    views: 1182,
    comments: 9,
    author: 'MyVow Team',
    relatedSlugs: ['proverbs-24-3-devotional', 'staying-is-not-settling'],
  },
  {
    youtubeId: 'COCO6fjBHvc',
    title: 'Boundaries in a Christian Marriage',
    slug: 'video-boundaries-in-a-christian-marriage',
    excerpt:
      'Drawing a line without drawing blood: the full session on boundaries that protect a marriage instead of punishing a spouse.',
    tags: 'video,boundaries,safety',
    poster:
      'https://images.unsplash.com/photo-1438032005730-c779502df39b?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 25,
    views: 1627,
    comments: 15,
    author: 'MyVow Team',
    relatedSlugs: ['boundaries-are-not-punishment', 'five-sentences-end-argument'],
  },
  {
    youtubeId: 'vI88tkHwHSQ',
    title: 'Live: Prayer for Marriages in Crisis',
    slug: 'video-live-prayer-for-marriages-in-crisis',
    excerpt:
      'The recording of a live prayer gathering for marriages in crisis. Watch it in full here, whenever you need it.',
    tags: 'video,live,prayer',
    poster:
      'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 31,
    views: 3380,
    comments: 47,
    author: 'MyVow Team',
    relatedSlugs: ['prayer-for-3am', 'praying-alone'],
  },
  {
    youtubeId: 'ptuiX_eShrA',
    title: 'Restoration Is a Process, Not a Moment',
    slug: 'video-restoration-is-a-process',
    excerpt:
      'What the months after the crisis actually look like, and why the slow version is the one that holds.',
    tags: 'video,restoration,testimony',
    poster:
      'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 37,
    views: 1943,
    comments: 21,
    author: 'MyVow Team',
    relatedSlugs: ['separated-eight-months', 'the-repair-attempt'],
  },
]

/** An 11-character video id. Anything else is not embeddable and is dropped. */
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

function videoPosts(): DisplayPost[] {
  return VIDEO_SEEDS.filter((seed) => VIDEO_ID.test(seed.youtubeId)).map((seed, index) => ({
    id: `video-${index + 1}`,
    title: seed.title,
    slug: seed.slug,
    excerpt: seed.excerpt,
    featuredImage: seed.poster,
    categories: 'Video',
    tags: seed.tags,
    publishedAt: daysAgo(seed.daysAgo),
    views: seed.views,
    // A watch page, not a read page. The roll hides the figure for these.
    readMinutes: 0,
    author: { displayName: seed.author, avatar: null },
    _count: { comments: seed.comments },
    youtubeId: seed.youtubeId,
    relatedSlugs: seed.relatedSlugs,
  }))
}

/**
 * Every sample post: the articles above, then the video library.
 *
 * Built here rather than with a spread inside the array literal above,
 * because VIDEO_SEEDS is declared after it and a spread would read it before
 * its initialiser had run.
 */
export const SAMPLE_POSTS: DisplayPost[] = [...ARTICLE_POSTS, ...videoPosts()]

/** Newest first — what the roll and the homepage both want. */
export function samplePostsByDate(): DisplayPost[] {
  return [...SAMPLE_POSTS].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  )
}

/** One sample post by slug, or null. Used by the article page and its metadata. */
export function findSamplePost(slug: string): DisplayPost | null {
  return SAMPLE_POSTS.find((post) => post.slug === slug) ?? null
}

/** True for a post in the Video category with a usable id. */
export function isVideoPost(post: DisplayPost): boolean {
  return Boolean(post.youtubeId && VIDEO_ID.test(post.youtubeId))
}

/** Rough read time for a real post that has no stored estimate. */
export function estimateReadMinutes(content: string): number {
  const words = content.trim().split(/\s+/).length
  return Math.max(1, Math.round(words / 200))
}
