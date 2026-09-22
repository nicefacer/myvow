/**
 * The single source of truth for pricing.
 *
 * MyVow sells two distinct product lines, each with its own tiers. They share
 * tier *names* but not prices, so keeping both here — and importing from here
 * everywhere — is what stops a third, invented set appearing again.
 *
 *   Matrimony+  the coach membership (coach landing page, homepage)
 *   ChatRestore    the AI companion subscription (/chatrestore)
 *
 * Stripe price IDs live in the environment, never here. These figures are the
 * display prices; the amount actually charged comes from Stripe.
 */

export type TierId = 'FREE' | 'STANDER' | 'MIRACLE'

export interface Tier {
  id: TierId
  name: string
  price: string
  cadence: string
  tag: string
  features: string[]
  highlight: boolean
}

/** Matrimony+ coach membership. */
export const MATRIMONY_TIERS: Tier[] = [
  {
    id: 'FREE',
    name: 'Basic',
    price: 'Free',
    cadence: '',
    tag: 'Community',
    features: [
      'Access to The Village (Forums)',
      'Anonymous Question Box',
      'Daily Check-ins & Mood Tracker',
      'Limited AI Crisis Triage',
    ],
    highlight: false,
  },
  {
    id: 'STANDER',
    name: 'Covenant Stander',
    price: '$9.99',
    cadence: '/month',
    tag: 'Most Chosen',
    features: [
      'Everything in Basic',
      'Full Access to The Learning Path',
      'Unlimited ChatRestore Chat',
      'Gamified Quizzes & Homework',
    ],
    highlight: true,
  },
  {
    id: 'MIRACLE',
    name: 'Miracle Mirror',
    price: '$29.99',
    cadence: '/month',
    tag: 'Deepest Care',
    features: [
      'Everything in Covenant Stander',
      'Custom AI Prayer & Fasting Plans',
      'Couples-Linked Account Progress',
      'Priority Support & Access to Retreats',
    ],
    highlight: false,
  },
]

/** ChatRestore subscription. */
export const MYVOW_AI_TIERS: Tier[] = [
  {
    id: 'FREE',
    name: 'Free',
    price: '$0',
    cadence: '/month',
    tag: 'Start here',
    features: [
      '200 messages per month',
      'Scripture-anchored responses',
      'Full safety pipeline',
      'Crisis escalation included',
    ],
    highlight: false,
  },
  {
    id: 'STANDER',
    name: 'Covenant Stander',
    price: '$19.99',
    cadence: '/month',
    tag: 'Most chosen',
    features: [
      'Unlimited messaging',
      'Deep Scripture Vault retrieval',
      'Personal memory & context',
      '7-day restoration plan',
    ],
    highlight: true,
  },
  {
    id: 'MIRACLE',
    name: 'Miracle Mirror',
    price: '$49.99',
    cadence: '/month',
    tag: 'Deepest care',
    features: [
      'Frontier model access',
      'Custom audio prayers',
      'Priority safety review',
      'Direct counsellor routing',
    ],
    highlight: false,
  },
]

/** Tier ids that unlock paid ChatRestore features. */
export const PAID_TIERS: TierId[] = ['STANDER', 'MIRACLE']

/* ===========================================================================
   ChatRestore — enterprise and API
   ---------------------------------------------------------------------------
   Individual tiers are MYVOW_AI_TIERS above. Organisations buy seats instead,
   and developers buy tokens. As with everything in this file these are display
   figures only; Stripe holds the amounts actually charged.
   =========================================================================== */

export interface EnterpriseTier {
  id: string
  name: string
  price: string
  cadence: string
  blurb: string
  seats: string
  cta: string
  ctaHref: string
  features: string[]
  highlight: boolean
}

/** Seat-based plans for churches, counselling practices and ministries. */
export const ENTERPRISE_TIERS: EnterpriseTier[] = [
  {
    id: 'TEAM',
    name: 'Team',
    price: '$25',
    cadence: '/seat/month',
    blurb: 'For a single church staff or a small counselling practice.',
    seats: 'From 5 seats',
    cta: 'Start a team',
    ctaHref: '/pricing#contact',
    // Marked against the code, not the sales deck. "(Planned)" means it is not
    // built yet; a reader deciding whether to buy can tell it apart from what
    // ships today. See the /ai pricing page, which renders these verbatim.
    features: [
      'Everything in Miracle Mirror, per seat',
      'Aggregate safety and escalation reporting',
      'SSO through your identity provider (Auth0, Entra ID)',
      'Member seat limits, enforced across your congregation',
      'Shared workspace and saved prompts (planned)',
      'Case handoff between counsellors (planned)',
    ],
    highlight: false,
  },
  {
    id: 'MINISTRY',
    name: 'Ministry',
    price: '$40',
    cadence: '/seat/month',
    blurb: 'For multi-campus ministries and denominational bodies.',
    seats: 'From 50 seats',
    cta: 'Talk to us',
    ctaHref: '/pricing#contact',
    features: [
      'Everything in Team',
      'Data residency choice (US or EU)',
      'Audit log export',
      'SCIM user provisioning (Entra ID, Okta)',
      'Custom doctrinal alignment profile (planned)',
      'A private scripture corpus, within licensing (planned)',
      'Dedicated crisis-escalation routing (planned)',
    ],
    highlight: true,
  },
  {
    id: 'ENTERPRISE',
    name: 'Enterprise',
    price: 'Custom',
    cadence: '',
    blurb: 'For health systems, insurers and national programmes.',
    seats: 'Unlimited seats',
    cta: 'Contact sales',
    ctaHref: '/pricing#contact',
    features: [
      'Everything in Ministry',
      // The BAA is real (a sealed agreement exists); the HIPAA scope is the
      // clinical lane only, which the /ai pricing HIPAA note spells out.
      'BAA for the clinical-therapist lane',
      'Custom procurement terms and a negotiated SLA',
      'Private model deployment, VPC or on-prem (planned)',
      'Fine-tuning on your own corpus (planned)',
      'Named solutions engineer (planned)',
    ],
    highlight: false,
  },
]

/**
 * Church plans: a congregation's access to the ChatRestore model.
 *
 * A separate list from ENTERPRISE_TIERS, which is the per-seat plan for
 * practitioners and entrepreneurs. These are the two real, distinct price lists
 * the owner runs; /church renders THESE, not the per-seat ones. The `id` values
 * are what Church.subscriptionTier stores, so a stored plan matches a published
 * price (the schema default is COMMUNITY, the entry-level plan).
 *
 * Church billing is not connected yet: no church can buy online, and plan and
 * price are confirmed with each church directly. That is stated on the page;
 * these figures are the list prices a briefing starts from.
 */
export interface ChurchTier {
  /** Stored on Church.subscriptionTier. */
  id: 'COMMUNITY' | 'IMPACT' | 'ENTERPRISE'
  name: string
  price: string
  cadence: string
  blurb: string
  /** Congregation-size guide, shown as the plan's scale line. */
  size: string
  /** The one plan carrying the badge. Exactly one tier sets this true. */
  highlight: boolean
  /** Screen-reader-and-sighted badge text for the highlighted plan. */
  badge?: string
}

export const CHURCH_TIERS: ChurchTier[] = [
  {
    id: 'COMMUNITY',
    name: 'Community',
    price: '$199',
    cadence: '/month',
    blurb: 'For a single congregation giving its members scripture-grounded support.',
    size: 'Up to 500 members',
    highlight: false,
  },
  {
    id: 'IMPACT',
    name: 'Impact',
    price: '$399',
    cadence: '/month',
    blurb: 'For a growing church supporting members across several ministries.',
    size: 'Up to 2,000 members',
    highlight: true,
    badge: 'Most Popular',
  },
  {
    id: 'ENTERPRISE',
    name: 'Enterprise',
    price: '$799+',
    cadence: '/month',
    blurb: 'For multi-campus churches and denominational networks.',
    size: 'Unlimited members',
    highlight: false,
  },
]

/** The id a new Church row carries until a plan is confirmed. */
export const DEFAULT_CHURCH_TIER: ChurchTier['id'] = 'COMMUNITY'

export interface ApiPrice {
  model: string
  base: string
  context: string
  /** USD per 1M input tokens. */
  input: string
  /** USD per 1M output tokens. */
  output: string
  bestFor: string
}

/**
 * Indicative API pricing, per 1M tokens.
 *
 * The two models are real and serve ChatRestore today: Meta Llama 3.1 8B and
 * 70B on Together AI (src/lib/ai/together.ts). What does NOT exist yet is a
 * public API a third party can buy tokens against -- that is the post-raise
 * "scale it" step. So these figures are indicative of where the resale price
 * would land, not a rate anyone can purchase at now, and API_AVAILABLE below
 * is what the page reads to say so plainly rather than implying a live product.
 *
 * They are also not "fine-tune" prices: the MVP runs the base Instruct
 * checkpoints. The earlier claim that both are fine-tunes described training
 * that has not happened.
 */
export const API_AVAILABLE = false

export const API_PRICING: ApiPrice[] = [
  {
    model: 'myvow-restore-8b',
    base: 'Llama 3.1 8B',
    context: '128K',
    input: '$0.20',
    output: '$0.60',
    bestFor: 'Triage, classification, high-volume screening',
  },
  {
    model: 'myvow-restore-70b',
    base: 'Llama 3.1 70B',
    context: '128K',
    input: '$0.90',
    output: '$2.70',
    bestFor: 'Full pastoral guidance and structured restoration plans',
  },
]

/** Volume commitments that reduce the per-token rate. */
export const API_VOLUME_DISCOUNTS = [
  { threshold: 'Under 50M tokens/month', discount: 'List price' },
  { threshold: '50M – 500M tokens/month', discount: '15% off' },
  { threshold: '500M – 5B tokens/month', discount: '30% off' },
  { threshold: 'Above 5B tokens/month', discount: 'Custom' },
]
