/**
 * Coach marketplace directory.
 *
 * Sample data. There is no CoachProfile model in the schema yet — titles,
 * rates, specialties, availability, ratings and testimonials have nowhere to
 * live — so the marketplace runs on this fixture until that model exists.
 * When it does, swap these reads for Prisma queries; the shapes below are
 * deliberately close to what those tables would return.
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
}

export interface CoachListing {
  id: string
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
  services: CoachService[]
  testimonials: CoachTestimonial[]
}

export const COACHES: CoachListing[] = [
  {
    id: '1',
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
  },
  {
    id: '2',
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
  },
  {
    id: '3',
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
  },
  {
    id: '4',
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
  },
  {
    id: '5',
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
  },
  {
    id: '6',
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
  },
]

/** All specialties across the directory, for the filter chips. */
export const ALL_SPECIALTIES = Array.from(
  new Set(COACHES.flatMap((coach) => coach.specialties))
).sort()

export function getCoachByHandle(handle: string): CoachListing | undefined {
  return COACHES.find((coach) => coach.handle === handle)
}
