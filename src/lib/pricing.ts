/**
 * The single source of truth for pricing.
 *
 * MyVow sells two distinct product lines, each with its own tiers. They share
 * tier *names* but not prices, so keeping both here — and importing from here
 * everywhere — is what stops a third, invented set appearing again.
 *
 *   Matrimony+  the coach membership (coach landing page, homepage)
 *   MyVow AI    the AI companion subscription (/myvow-ai)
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
      'Unlimited MyVow AI Chat',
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

/** MyVow AI subscription. */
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

/** Tier ids that unlock paid MyVow AI features. */
export const PAID_TIERS: TierId[] = ['STANDER', 'MIRACLE']
