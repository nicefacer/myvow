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
  /** A video page's standfirst, and its meta description. Video posts only. */
  videoSummary?: string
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
 * `title` is the video's published title, lightly normalised for a page
 * heading: sentence capitalisation kept where the published title shouts a
 * word for emphasis, an unclosed bracket closed, a dropped letter restored.
 * Nothing is rewritten, because the title is what a search engine indexes and
 * what someone who half-remembers the video will type. `slug` is derived from
 * it, and changing a slug after publication costs the page its history, so
 * these are worth getting right once.
 *
 * `summary` is the standfirst on the watch page and the meta description. It
 * restates the video's own subject and promises nothing the title does not --
 * the videos themselves are not readable from this environment, so a summary
 * that invented specifics would be putting a claim we cannot check into
 * structured data.
 *
 * STILL TO EDIT: `poster` reuses an image from the existing library so nothing
 * renders broken. A still from the video itself is better, and should be
 * served from MyVow's own media -- not from the video host, which would mean
 * a request to that host on every view of the blog roll.
 */
interface VideoSeed {
  youtubeId: string
  title: string
  slug: string
  /** The card line on the roll. */
  excerpt: string
  /** The standfirst on the watch page, and the page's meta description. */
  summary: string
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
    title:
      'Testimony: My 7 Days of Fasting and Prayer — After Separation, How God Restored My Marriage',
    slug: 'video-7-day-fasting-testimony-god-restored-my-marriage',
    excerpt:
      'A first-hand testimony of seven days of fasting and prayer after a separation, and the restoration that followed. Plays in full here on MyVow.',
    summary:
      'A first-hand testimony: seven days of fasting and prayer after a separation, and how God restored the marriage. Watch the full video here on MyVow.',
    tags: 'video,testimony,fasting,prayer,separation,restoration',
    poster:
      'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 4,
    views: 2140,
    comments: 18,
    author: 'MyVow Team',
    relatedSlugs: ['separated-eight-months', 'prayer-for-3am'],
  },
  {
    youtubeId: 'PaOGFmZ_lFs',
    title: 'How I Restored and Strengthened My Marriage Through the Daniel Fast',
    slug: 'video-daniel-fast-marriage-restoration',
    excerpt:
      'What the Daniel fast looked like in one marriage, and what it changed. The full teaching plays on this page.',
    summary:
      'What the Daniel fast looked like in one marriage, and what changed because of it. The full video plays here on MyVow, with no account needed.',
    tags: 'video,daniel fast,fasting,prayer,restoration',
    poster:
      'https://images.unsplash.com/photo-1499209974431-9dddcece7f88?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 8,
    views: 1760,
    comments: 24,
    author: 'MyVow Team',
    relatedSlugs: ['praying-alone', 'proverbs-24-3-devotional'],
  },
  {
    youtubeId: '-k9hPPsoyBg',
    title: "You're Sharing TOO MUCH of Your Marriage With the WRONG People",
    slug: 'video-sharing-too-much-of-your-marriage-with-the-wrong-people',
    excerpt:
      'On who gets to hear about your marriage, and the damage done by telling the wrong person. Watch it in full here.',
    summary:
      'On who gets to hear about your marriage and what it costs when that is the wrong person. The full video plays here on MyVow.',
    tags: 'video,boundaries,wise counsel,privacy',
    poster:
      'https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 12,
    views: 1395,
    comments: 11,
    author: 'MyVow Team',
    relatedSlugs: ['boundaries-are-not-punishment', 'five-sentences-end-argument'],
  },
  {
    youtubeId: 'xy_yPqrOwlE',
    title: 'How to Fast for Your Husband Correctly',
    slug: 'video-how-to-fast-for-your-husband-correctly',
    excerpt:
      'Fasting for your husband, done in a way that is prayer rather than pressure. The full teaching streams on this page.',
    summary:
      'How to fast for your husband correctly — praying for him rather than at him. Watch the full video here on MyVow, no account needed.',
    tags: 'video,fasting,prayer,husband',
    poster:
      'https://images.unsplash.com/photo-1438032005730-c779502df39b?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 16,
    views: 2015,
    comments: 29,
    author: 'MyVow Team',
    relatedSlugs: ['praying-alone', 'prayer-for-3am'],
  },
  {
    youtubeId: 'HWz09ChRVfw',
    title: 'Stop Begging Your Husband for Reconciliation',
    slug: 'video-stop-begging-your-husband-for-reconciliation',
    excerpt:
      'Why pleading for reconciliation works against the thing you are pleading for — and what to do instead. Plays here on MyVow.',
    summary:
      'Why pleading for reconciliation works against the very thing you are asking for, and what to do instead. The full video plays here on MyVow.',
    tags: 'video,reconciliation,dignity,boundaries',
    poster:
      'https://images.unsplash.com/photo-1508672019048-805c876b67e2?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 20,
    views: 1182,
    comments: 9,
    author: 'MyVow Team',
    relatedSlugs: ['boundaries-are-not-punishment', 'staying-is-not-settling'],
  },
  {
    youtubeId: 'COCO6fjBHvc',
    title: "How to Stop a Divorce You Don't Want",
    slug: 'video-how-to-stop-a-divorce-you-dont-want',
    excerpt:
      'For the spouse who did not choose this and does not want it. The full teaching plays on this page.',
    summary:
      'For the spouse who did not choose this and does not want it: what can still be done when a divorce is moving. Watch the full video here on MyVow.',
    tags: 'video,divorce,crisis,restoration',
    poster:
      'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 25,
    views: 1627,
    comments: 15,
    author: 'MyVow Team',
    relatedSlugs: ['first-hour-after-you-find-out', 'the-repair-attempt'],
  },
  {
    youtubeId: 'vI88tkHwHSQ',
    title:
      'Do Not Envy the Strange Woman in Your Marriage: Your Expectation Shall Not Be Cut Short',
    slug: 'video-do-not-envy-the-strange-woman-in-your-marriage',
    excerpt:
      'A live session on holding your ground, and on an expectation that is not cut off. Watch the recording in full here.',
    summary:
      'A live session on refusing to envy the other woman, and on an expectation that is not cut off. The recording plays in full here on MyVow.',
    tags: 'video,live,prayer,scripture,endurance',
    poster:
      'https://images.unsplash.com/photo-1504052434569-70ad5836ab65?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 31,
    views: 3380,
    comments: 47,
    author: 'MyVow Team',
    relatedSlugs: ['praying-alone', 'prayer-for-3am'],
  },
  {
    youtubeId: 'ptuiX_eShrA',
    title: 'I Stopped Begging My Husband for Love — Everything Changed (Part 2)',
    slug: 'video-i-stopped-begging-my-husband-for-love-part-2',
    excerpt:
      'Part two of a testimony about what changed once the begging stopped. The full video plays on this page.',
    summary:
      'Part two of a testimony: what changed in the marriage once the begging for love stopped. Watch the full video here on MyVow.',
    tags: 'video,testimony,dignity,boundaries',
    poster:
      'https://images.unsplash.com/photo-1516585427167-9f4af9627e6c?auto=format&fit=crop&q=80&w=1200',
    daysAgo: 37,
    views: 1943,
    comments: 21,
    author: 'MyVow Team',
    relatedSlugs: ['staying-is-not-settling', 'separated-eight-months'],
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
    videoSummary: seed.summary,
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
