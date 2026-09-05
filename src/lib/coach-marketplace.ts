/**
 * The counsellor marketplace: what being listed is worth, and the vetting
 * questionnaire that decides who gets listed.
 *
 * The benefits copy and the form both read from here so the promise made on
 * /coach/meet-your-coach and the commitment made on /coach/apply cannot drift
 * apart — particularly the take-rate, which a counsellor formally accepts.
 */

import {
  BadgeCheck,
  BookOpenText,
  CalendarCheck,
  Landmark,
  LineChart,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react'

/* ===========================================================================
   Commercial terms
   =========================================================================== */

/**
 * Platform take-rate, as a percentage of each completed milestone.
 *
 * Flat, and inclusive of merchant processing — the counsellor is never billed
 * a separate card fee on top. It applies the same way to monthly retainers and
 * to per-session engagements.
 *
 * Applications store the rate that was on screen when they accepted
 * (`acceptedTakeRate`), so changing this figure never silently rewrites what
 * an existing counsellor agreed to.
 */
export const PLATFORM_TAKE_RATE = 17

export const TAKE_RATE_LABEL = `${PLATFORM_TAKE_RATE}%`

export const TAKE_RATE_TERMS =
  `A flat ${TAKE_RATE_LABEL} platform take-rate is applied on successful confirmation of completed ` +
  `client milestones. It is inclusive of merchant processing fees — there is no separate card ` +
  `charge — and applies identically whether you bill monthly or per engagement.`

/* ===========================================================================
   Why a clinician would want to be listed
   =========================================================================== */

export interface MarketplaceBenefit {
  icon: typeof BadgeCheck
  title: string
  body: string
}

export const MARKETPLACE_BENEFITS: MarketplaceBenefit[] = [
  {
    icon: Users,
    title: 'Referrals already in crisis, already committed',
    body: 'Couples reach your profile after working through ChatRestore — assessed, oriented, and past the stage of wondering whether they need help. You meet them at the point of decision, not the point of doubt.',
  },
  {
    icon: BadgeCheck,
    title: 'A credential that is checked, not claimed',
    body: 'Every listing carries a verified licence and jurisdiction. Because we verify before we publish, the badge on your profile means something to the couple reading it.',
  },
  {
    icon: ShieldCheck,
    title: 'Clinical work, without the platform risk',
    body: 'Encrypted video and chat, session records held to a clinical standard, and a safety pipeline that escalates danger before it reaches your inbox unannounced.',
  },
  {
    icon: Landmark,
    title: 'Escrow that pays on milestones, not on hope',
    body: `Funds are held and released automatically as milestones are confirmed. A flat ${TAKE_RATE_LABEL}, merchant fees included — no chasing invoices, no reconciling card statements.`,
  },
  {
    icon: BookOpenText,
    title: 'A theological position you do not have to defend',
    body: 'Couples arrive knowing the framework. You spend the first session on their marriage rather than establishing that Scripture belongs in the room.',
  },
  {
    icon: CalendarCheck,
    title: 'Your calendar, your rates, your caseload',
    body: 'Set availability, set fees, cap your intake. The marketplace routes to you; it does not schedule over you.',
  },
  {
    icon: LineChart,
    title: 'Practice growth you can see',
    body: 'Profile views, enquiry-to-booking conversion, retention, and outcome ratings — the numbers a private practice usually has to guess at.',
  },
  {
    icon: Sparkles,
    title: 'ChatRestore holds clients between sessions',
    body: 'Structured guidance and handoff-ready notes while you are with someone else, so a fortnightly cadence stops feeling like a fortnight of silence.',
  },
]

/** What a listing actually requires — shown to signal that the gate is real. */
export const MARKETPLACE_STANDARDS = [
  'Active, verifiable licensure in your state of primary jurisdiction',
  'A written theological framework reviewed by our clinical panel',
  'A private, soundproof room for encrypted sessions',
  'Agreement to the milestone escrow and safety-escalation protocols',
]

/* ===========================================================================
   Section A — clinical profile
   =========================================================================== */

export const PROFESSIONAL_DESIGNATIONS = [
  'LMFT — Licensed Marriage & Family Therapist',
  'LPC — Licensed Professional Counselor',
  'LCSW — Licensed Clinical Social Worker',
  'Licensed Psychologist',
  'Certified Biblical Counselor',
  'Ordained Pastoral Counselor',
] as const

export const CLINICAL_SPECIALTIES = [
  'Pre-Marital Preparation',
  'Marriage Restoration & Severe Marital Deadlock',
  'Domestic Conflict & Crisis Intervention',
  'Youth & Adolescent Behavioral Care',
  'Trauma-Informed Grief Recovery',
  'Substance Use Disorder & Addiction Recovery',
  'Military Veteran Support & Moral Injury',
] as const

/* ===========================================================================
   Section B — theological position
   =========================================================================== */

export const PROFESSIONAL_NETWORKS = [
  'American Association of Christian Counselors (AACC)',
  'Christian Association for Psychological Studies (CAPS)',
  'Association of Certified Biblical Counselors (ACBC)',
  'Focus on the Family Christian Counselors Network',
  'None of the above / Other local church ordained network',
] as const

export const THEOLOGY_PROMPT =
  'Describe your personal framework for integrating Christian scripture and systematic theology with modern psychological methodologies. How do you approach the reinterpretation of secular clinical frameworks through a distinct biblical worldview?'

export const GRIDLOCK_PROMPT =
  'In your clinical experience, how do you handle scenarios where an individual or couple encounters severe marital gridlock or secular filing considerations, while maintaining a commitment to biblical restoration parameters?'
