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
  author: { firstName: string; lastName: string; avatar: string | null }
  _count: { comments: number }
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
] as const

function daysAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  date.setHours(9, 0, 0, 0)
  return date.toISOString()
}

export const SAMPLE_POSTS: DisplayPost[] = [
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
    author: { firstName: 'Sarah', lastName: 'Jenkins', avatar: null },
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
    author: { firstName: 'Michael', lastName: 'Owens', avatar: null },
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
    author: { firstName: 'Grace', lastName: 'Abiodun', avatar: null },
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
    author: { firstName: 'Grace', lastName: 'Abiodun', avatar: null },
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
    author: { firstName: 'Emma', lastName: 'Hart', avatar: null },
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
    author: { firstName: 'Michael', lastName: 'Owens', avatar: null },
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
    author: { firstName: 'Sarah', lastName: 'Jenkins', avatar: null },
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
    author: { firstName: 'Grace', lastName: 'Abiodun', avatar: null },
    _count: { comments: 76 },
  },
  {
    id: 'post-9',
    title: 'The Repair Attempt: The Smallest Move That Saves a Marriage',
    slug: 'the-repair-attempt',
    excerpt:
      'Researchers can predict divorce with startling accuracy by watching one thing: whether repair attempts land. Here is how to make one, and how to receive one.',
    featuredImage:
      'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=1200',
    categories: 'Marriage',
    tags: 'repair,research,practical',
    publishedAt: daysAgo(41),
    views: 2905,
    readMinutes: 7,
    author: { firstName: 'Samantha', lastName: 'Lee', avatar: null },
    _count: { comments: 52 },
  },
]

/** Newest first — what the roll and the homepage both want. */
export function samplePostsByDate(): DisplayPost[] {
  return [...SAMPLE_POSTS].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  )
}

/** Rough read time for a real post that has no stored estimate. */
export function estimateReadMinutes(content: string): number {
  const words = content.trim().split(/\s+/).length
  return Math.max(1, Math.round(words / 200))
}
