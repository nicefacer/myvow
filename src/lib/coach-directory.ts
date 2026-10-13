import { prisma } from '@/lib/prisma'
import type { CoachStorefrontTheme } from '@/lib/coach-storefront/sections'
import { isUserOnline } from '@/lib/presence/presence'
import { coachResponseMinutes } from '@/lib/presence/response-time'

/**
 * Coach marketplace directory.
 *
 * Backed by the real `CoachProfile` model. The sample listings below are a
 * development-only stand-in while no profile has been published; production
 * never serves them.
 */

export interface CoachService {
  id: string
  title: string
  price: string
  type: 'video' | 'in-person' | 'async'
  duration: string
}

export interface CoachTestimonial {
  id: string
  text: string
  author: string
  videoMediaId?: string | null
}

export interface CoachListing {
  id: string
  /** The coach's own user id, so the storefront can ask about her presence. */
  userId: string
  handle: string
  name: string
  title: string
  avatar: string
  cover: string
  rating: number
  reviews: number
  price: string
  location: string
  languages: string[]
  specialties: string[]
  about: string
  isBoosted: boolean
  acceptingClients: boolean
  /** The accent the storefront renders in; the coach picks it in her editor. */
  theme: CoachStorefrontTheme
  services: CoachService[]
  testimonials: CoachTestimonial[]
  online: boolean
  /** Median minutes to first reply, or null when below the floor. */
  responseMinutes: number | null
}

const DELIVERY_MODE: Record<string, CoachService['type']> = {
  VIDEO: 'video',
  IN_PERSON: 'in-person',
  ASYNC: 'async',
}

function formatMoney(amount: unknown, currency: string): string {
  const value = Number(amount ?? 0)
  if (!value) return 'Free'
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 0 })
      .format(value)
  } catch {
    return `$${value}`
  }
}

/* ---------------------------------------------------------------------------
   Sample listings — shown only when nothing is published yet.
   --------------------------------------------------------------------------- */

export const SAMPLE_COACHES: CoachListing[] = [
  {
    id: 'sample-1',
    userId: 'sample-user-1',
    handle: 'dr-sarah-jenkins',
    name: 'Dr. Sarah Jenkins',
    title: 'Licensed Marriage & Family Therapist',
    avatar: 'https://i.pravatar.cc/300?u=sarah-jenkins',
    cover:
      'https://images.unsplash.com/photo-1520333789090-1afc82db536a?auto=format&fit=crop&q=80&w=1200',
    rating: 4.9,
    reviews: 124,
    price: '$120/hr',
    location: 'Remote & Seattle, WA',
    languages: ['English'],
    specialties: ['Communication', 'Infidelity recovery', 'Conflict resolution'],
    about:
      'I help couples rebuild trust and change how they speak to each other. Fifteen years of clinical practice, and a conviction that most marriages do not fail from lack of love but from unrepaired ruptures.',
    isBoosted: true,
    acceptingClients: true,
    theme: 'PLUM',
    services: [
      { id: 's1', title: 'Initial consultation', price: '$120', type: 'video', duration: '60 min' },
      { id: 's2', title: 'Couples intensive', price: '$300', type: 'video', duration: '3 hours' },
      { id: 's3', title: 'Between-session support', price: '$45', type: 'async', duration: 'Weekly' },
    ],
    testimonials: [
      {
        id: 't1',
        text: 'Sarah completely changed how we talk to each other. We went from constant bickering to actually listening.',
        author: 'David & Emma',
      },
      {
        id: 't2',
        text: 'The structured approach helped us rebuild trust after a major breach. I did not think that was possible.',
        author: 'Anonymous',
      },
    ],
    online: false,
    responseMinutes: null,
  },
  {
    id: 'sample-2',
    userId: 'sample-user-2',
    handle: 'pastor-michael-owens',
    name: 'Pastor Michael Owens',
    title: 'Certified Christian Counselor',
    avatar: 'https://i.pravatar.cc/300?u=michael-owens',
    cover:
      'https://images.unsplash.com/photo-1438032005730-c779502df39b?auto=format&fit=crop&q=80&w=1200',
    rating: 4.8,
    reviews: 89,
    price: '$95/hr',
    location: 'Remote & Atlanta, GA',
    languages: ['English'],
    specialties: ['Pre-marital', 'Faith-based guidance', 'Forgiveness'],
    about:
      'Twenty-two years of pastoral counselling. I work with couples who want scripture at the centre of the room, not as a footnote — and who are ready to do the unglamorous work of repair.',
    isBoosted: true,
    acceptingClients: true,
    theme: 'PLUM',
    services: [
      { id: 's1', title: 'Pre-marital course', price: '$400', type: 'video', duration: '6 sessions' },
      { id: 's2', title: 'Restoration session', price: '$95', type: 'video', duration: '60 min' },
    ],
    testimonials: [
      {
        id: 't1',
        text: 'He never took sides and never let either of us off the hook. That is exactly what we needed.',
        author: 'The Adeyemi family',
      },
    ],
    online: false,
    responseMinutes: null,
  },
  {
    id: 'sample-3',
    userId: 'sample-user-3',
    handle: 'emma-david-coaching',
    name: 'Emma & David Hart',
    title: 'Relationship Coaches',
    avatar: 'https://i.pravatar.cc/300?u=emma-hart',
    cover:
      'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&q=80&w=1200',
    rating: 5.0,
    reviews: 42,
    price: '$140/hr',
    location: 'Remote',
    languages: ['English', 'Spanish'],
    specialties: ['Couples coaching', 'Blended families', 'Intimacy'],
    about:
      'We coach as a couple, because hearing it from both sides changes what lands. We came through our own separation in 2014 and have walked with couples ever since.',
    isBoosted: false,
    acceptingClients: true,
    theme: 'PLUM',
    services: [
      { id: 's1', title: 'Couple-to-couple session', price: '$140', type: 'video', duration: '75 min' },
      { id: 's2', title: 'Weekend reset', price: '$650', type: 'in-person', duration: '2 days' },
    ],
    testimonials: [
      {
        id: 't1',
        text: 'Hearing a couple who had actually been where we were made all the difference.',
        author: 'Rachel & Tom',
      },
    ],
    online: false,
    responseMinutes: null,
  },
  {
    id: 'sample-4',
    userId: 'sample-user-4',
    handle: 'grace-abiodun',
    name: 'Grace Abiodun',
    title: 'Trauma-Informed Marriage Counsellor',
    avatar: 'https://i.pravatar.cc/300?u=grace-abiodun',
    cover:
      'https://images.unsplash.com/photo-1499209974431-9dddcece7f88?auto=format&fit=crop&q=80&w=1200',
    rating: 4.9,
    reviews: 67,
    price: '$110/hr',
    location: 'Remote & Lagos, NG',
    languages: ['English', 'Yoruba'],
    specialties: ['Trauma', 'Emotional safety', 'Boundaries'],
    about:
      'I work with women who have been told to be patient for too long. Restoration is the goal, and safety is the floor — never the other way round.',
    isBoosted: false,
    acceptingClients: true,
    theme: 'PLUM',
    services: [
      { id: 's1', title: 'Safety-first assessment', price: '$110', type: 'video', duration: '60 min' },
      { id: 's2', title: 'Ongoing support', price: '$95', type: 'video', duration: '50 min' },
    ],
    testimonials: [
      {
        id: 't1',
        text: 'She was the first person who told me my instincts were not the problem.',
        author: 'Anonymous',
      },
    ],
    online: false,
    responseMinutes: null,
  },
  {
    id: 'sample-5',
    userId: 'sample-user-5',
    handle: 'james-wilson',
    name: 'James Wilson',
    title: 'Life & Relationship Coach',
    avatar: 'https://i.pravatar.cc/300?u=james-wilson',
    cover:
      'https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&q=80&w=1200',
    rating: 4.7,
    reviews: 53,
    price: '$85/hr',
    location: 'Remote & Manchester, UK',
    languages: ['English'],
    specialties: ['Career & marriage balance', 'Pre-marital', 'Communication'],
    about:
      'Most of the couples I see are not falling apart — they are simply exhausted and out of sync. I help them get their week, their money and their words back in order.',
    isBoosted: false,
    acceptingClients: false,
    theme: 'PLUM',
    services: [
      { id: 's1', title: 'Discovery call', price: 'Free', type: 'video', duration: '20 min' },
      { id: 's2', title: 'Coaching block', price: '$320', type: 'video', duration: '4 sessions' },
    ],
    testimonials: [
      {
        id: 't1',
        text: 'Practical, unsentimental, and it worked. Our Sundays are ours again.',
        author: 'Priya & Sam',
      },
    ],
    online: false,
    responseMinutes: null,
  },
  {
    id: 'sample-6',
    userId: 'sample-user-6',
    handle: 'samantha-lee',
    name: 'Samantha Lee',
    title: 'Marriage Therapist',
    avatar: 'https://i.pravatar.cc/300?u=samantha-lee',
    cover:
      'https://images.unsplash.com/photo-1516585427167-9f4af9627e6c?auto=format&fit=crop&q=80&w=1200',
    rating: 4.8,
    reviews: 91,
    price: '$130/hr',
    location: 'Remote & Vancouver, BC',
    languages: ['English', 'Mandarin'],
    specialties: ['Conflict', 'Intimacy', 'Rebuilding after separation'],
    about:
      'I specialise in the season after a separation, when both people want to try again but neither knows how to start. Slow, structured, and honest about what it costs.',
    isBoosted: false,
    acceptingClients: true,
    theme: 'PLUM',
    services: [
      { id: 's1', title: 'Reconnection session', price: '$130', type: 'video', duration: '60 min' },
      { id: 's2', title: 'Six-week programme', price: '$700', type: 'video', duration: '6 sessions' },
    ],
    testimonials: [
      {
        id: 't1',
        text: 'We had been separated for eight months. She gave us a way back that did not pretend nothing happened.',
        author: 'Anonymous',
      },
    ],
    online: false,
    responseMinutes: null,
  },
]

/* ---------------------------------------------------------------------------
   Data access
   --------------------------------------------------------------------------- */

/**
 * A session card's price.
 *
 * Reads priceCents, NOT the `price` Decimal: that column's own schema comment
 * says "@deprecated read priceCents instead" and it is nullable, while
 * priceCents is non-null with @default(0). toListing used to read `price`, so
 * a CoachService created with only priceCents set rendered broken money on the
 * public storefront -- which is every service a coach creates.
 */
export function servicePrice(service: { priceCents: number; currency: string }): string {
  const amount = service.priceCents / 100
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: service.currency || 'USD',
    }).format(amount)
  } catch {
    // Intl.NumberFormat throws RangeError on a currency code it does not
    // recognise, and this runs inside getCoaches's try block -- so the throw
    // was swallowed and the WHOLE marketplace returned an empty list. Same
    // guard as formatMoney above.
    return `$${amount.toFixed(2)}`
  }
}

/**
 * How long or how often, in the coach's words where she gave them.
 *
 * The derived "<n> min" cannot say "3 hours" and says nothing at all for a
 * RETAINER, which has no durationMinutes.
 */
export function serviceLabel(service: {
  durationLabel: string | null
  durationMinutes: number | null
}): string {
  const label = service.durationLabel?.trim()
  if (label) return label
  return service.durationMinutes ? `${service.durationMinutes} min` : ''
}

/**
 * Is a boost running right now?
 *
 * A past `boostedUntil` is an EXPIRED boost, not a boost -- which is the whole
 * reason this is a predicate rather than a sort key. See rankByBoost.
 */
function boostIsLive(boostedUntil: Date | string | null | undefined): boolean {
  if (!boostedUntil) return false
  const at = boostedUntil instanceof Date ? boostedUntil : new Date(boostedUntil)
  return !Number.isNaN(at.getTime()) && at.getTime() > Date.now()
}

/**
 * Live-boosted service cards first, everything else left in `sortOrder`.
 *
 * A stable partition, so the coach's own arrangement still decides the order
 * among her unboosted cards -- the same reasoning as rankByBoost.
 */
function rankServicesByBoost<T extends { boostedUntil?: Date | null }>(services: T[]): T[] {
  return [...services].sort((a, b) => {
    const aLive = boostIsLive(a.boostedUntil)
    const bLive = boostIsLive(b.boostedUntil)
    if (aLive !== bLive) return aLive ? -1 : 1
    return 0
  })
}

/** Map a published CoachProfile row onto the listing shape the UI renders. */
function toListing(profile: any): CoachListing {
  return {
    id: profile.id,
    userId: profile.userId,
    handle: profile.handle,
    name: profile.displayName,
    title: profile.title,
    avatar: profile.avatar ?? '',
    cover: profile.coverImage ?? '',
    rating: profile.ratingAverage ?? 0,
    reviews: profile.ratingCount ?? 0,
    price: profile.startingRate
      ? `${formatMoney(profile.startingRate, profile.rateCurrency)}/hr`
      : 'Enquire',
    location: profile.location ?? 'Remote',
    languages: profile.languages ?? [],
    specialties: profile.specialties ?? [],
    about: profile.about,
    // Admin placement OR a live paid boost. This read isFeatured alone, so a
    // coach who paid for a boost got the placement and never the badge.
    isBoosted: Boolean(profile.isFeatured) || boostIsLive(profile.boostedUntil),
    acceptingClients: profile.acceptingClients,
    theme: profile.theme ?? 'PLUM',
    services: rankServicesByBoost(profile.services ?? [])
      // A one-client price agreed in chat is not part of the public storefront.
      .filter((service: any) => service.isListed !== false)
      .map((service: any) => ({
        id: service.id,
        title: service.title,
        price: servicePrice(service),
        type: DELIVERY_MODE[service.deliveryMode] ?? 'video',
        duration: serviceLabel(service),
      })),
    testimonials: (profile.testimonials ?? []).map((testimonial: any) => ({
      id: testimonial.id,
      text: testimonial.body,
      author: testimonial.authorLabel,
      videoMediaId: testimonial.videoMediaId ?? null,
    })),
    // Filled in by getCoachByHandle: a directory list does not need per-card
    // presence, and toListing stays synchronous.
    online: false,
    responseMinutes: null,
  }
}

export interface DirectoryResult {
  coaches: CoachListing[]
  usingSamples: boolean
}

/**
 * Whether invented listings may stand in for real ones.
 *
 * The samples exist so a local or preview environment has something to render
 * before any coach has published. In production they are a liability: a
 * visitor could open a storefront, read a rating and try to book a person who
 * does not exist. Now that a coach can actually create and publish a
 * storefront, the fallback is development-only.
 */
function samplesAllowed(): boolean {
  return process.env.NODE_ENV !== 'production'
}

/**
 * Published coaches, featured first. When none are published, development
 * falls back to samples; production returns an honest empty list.
 */
/**
 * Moves profiles with a LIVE boost to the front, keeping everything else in
 * the order the database returned.
 *
 * Done here rather than in the `orderBy` for one reason: SQL would have to
 * sort on `boostedUntil DESC NULLS LAST`, and that ranks an EXPIRED boost
 * above a profile that never bought one -- a boost that ran last March would
 * outrank an honest listing forever. The comparison that matters is
 * `boostedUntil > now`, which is a predicate, not a sort key.
 *
 * A stable partition rather than a full re-sort, so `isFeatured` and
 * `ratingAverage` still decide the order inside each group. Array.prototype
 * .sort is specified as stable, so this preserves it.
 */
function rankByBoost<T extends { boostedUntil: Date | null; isFeatured: boolean }>(
  profiles: T[]
): T[] {
  const now = Date.now()
  const live = (profile: T): boolean =>
    profile.boostedUntil !== null && profile.boostedUntil.getTime() > now
  // isFeatured stays the outer key: an admin's own placement is not for sale.
  return [...profiles].sort((a, b) => {
    if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1
    const aLive = live(a)
    const bLive = live(b)
    if (aLive !== bLive) return aLive ? -1 : 1
    return 0
  })
}

export async function getCoaches(): Promise<DirectoryResult> {
  try {
    const profiles = await prisma.coachProfile.findMany({
      where: { isPublished: true },
      orderBy: [{ isFeatured: 'desc' }, { ratingAverage: 'desc' }],
      include: {
        services: { orderBy: { sortOrder: 'asc' } },
        testimonials: { where: { isPublished: true } },
      },
    })

    if (profiles.length > 0) {
      return { coaches: rankByBoost(profiles).map(toListing), usingSamples: false }
    }
  } catch (err) {
    console.error('[coach-directory] query failed', err)
  }

  return samplesAllowed()
    ? { coaches: SAMPLE_COACHES, usingSamples: true }
    : { coaches: [], usingSamples: false }
}

/** One coach by handle; development also resolves the sample handles. */
export async function getCoachByHandle(handle: string): Promise<CoachListing | undefined> {
  try {
    const profile = await prisma.coachProfile.findFirst({
      where: { handle, isPublished: true },
      include: {
        services: { orderBy: { sortOrder: 'asc' } },
        testimonials: { where: { isPublished: true } },
      },
    })
    if (profile) {
      const listing = toListing(profile)
      // A presence lookup that fails must not make a live storefront vanish.
      try {
        const [online, responseMinutes] = await Promise.all([
          isUserOnline(listing.userId),
          coachResponseMinutes(listing.userId),
        ])
        return { ...listing, online, responseMinutes }
      } catch (err) {
        console.error('[coach-directory] presence lookup failed', err)
        return listing
      }
    }
  } catch (err) {
    console.error('[coach-directory] lookup failed', err)
  }

  return samplesAllowed()
    ? SAMPLE_COACHES.find((coach) => coach.handle === handle)
    : undefined
}

/**
 * Handles to pre-render. Published profiles when they exist; otherwise the
 * sample handles in development and nothing in production.
 */
export async function getCoachHandles(): Promise<string[]> {
  try {
    const profiles = await prisma.coachProfile.findMany({
      where: { isPublished: true },
      select: { handle: true },
    })
    if (profiles.length > 0) return profiles.map((p) => p.handle)
  } catch {
    /* fall through to samples */
  }
  return samplesAllowed() ? SAMPLE_COACHES.map((coach) => coach.handle) : []
}

/** Every specialty in the directory, for the filter chips. */
export function specialtiesFrom(coaches: CoachListing[]): string[] {
  return Array.from(new Set(coaches.flatMap((coach) => coach.specialties))).sort()
}
