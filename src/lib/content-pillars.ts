/**
 * The content pillars, as types rather than a document.
 *
 * Same reasoning as src/lib/divisions/registry.ts: the roadmap page and the
 * code must not be able to disagree. A pillar plan that lives only in a
 * markdown file drifts the first time a pillar is renamed or dropped, and the
 * milestones page would go on showing work nobody is doing. So the list lives
 * here, docs/myvow-pillar-content.md carries the rationale and points back at
 * this file, and the milestones rows are derived (src/lib/ai-milestone-seed.ts).
 *
 * Nothing here is written yet. Every pillar is PLANNED, `plannedPath` is the
 * route a pillar would get and not a route that resolves today, and the seed
 * refuses to claim otherwise -- this is read by investors.
 *
 * What this file is NOT: a safety path. Domestic violence, self-harm and the
 * 2am hour are handled by guardChatRequest and the division registry's
 * safetyPriority, and they are deliberately absent from the pillar list. See
 * the "Not a pillar" section of the doc for why we do not chase that traffic.
 */

export type PillarStatus = 'PLANNED' | 'IN_PROGRESS' | 'PUBLISHED'

/**
 * Why a piece can earn its place. A pillar that is neither searchable nor
 * shareable is a pillar nobody asked for.
 */
export type PillarIntent = 'SEARCHABLE' | 'SHAREABLE' | 'BOTH'

/** Who is reading. Mirrors the use-case categories in chatrestore-use-cases.ts. */
export type PillarAudience =
  | 'the spouse standing alone'
  | 'couples rebuilding'
  | 'pastors and churches'
  | 'counsellors and coaches'

export interface ContentPillar {
  id: string
  /** Hub page title, written as the reader would say it. */
  title: string
  audience: PillarAudience
  intent: PillarIntent
  /** The single query the hub is built to answer. One, not a list. */
  targetKeyword: string
  /** The route this hub would take. Does not resolve yet -- all pillars are PLANNED. */
  plannedPath: string
  /**
   * Why this pillar exists, in one sentence. Goes on the milestones page as
   * the row summary, so it has to read as a reason and not as a keyword.
   */
  rationale: string
  /** Cluster spokes. Each becomes its own post linking up to the hub. */
  spokes: string[]
  status: PillarStatus
}

export const CONTENT_PILLARS: readonly ContentPillar[] = [
  {
    id: 'standing_alone',
    title: 'Standing for your marriage when you are the only one trying',
    audience: 'the spouse standing alone',
    intent: 'BOTH',
    targetKeyword: 'how to save my marriage when my husband won’t try',
    plannedPath: '/guides/standing-alone',
    rationale:
      'The largest group arriving here is one wife with no second participant, and every other page on this subdomain describes the product from the inside rather than answering her.',
    spokes: [
      'What to do when he refuses counselling',
      'Standing alone without becoming a doormat: boundaries that are not ultimatums',
      'Praying for a marriage your spouse has stopped praying for',
      'The Scripture that actually fits a marriage in trouble',
      'Rebuilding yourself during the waiting',
      'How long do you stand? Naming your own line in advance',
      'Telling your family and your church without losing either',
    ],
    status: 'PLANNED',
  },
  {
    id: 'counselling_explained',
    title: 'Christian marriage counselling, explained',
    audience: 'couples rebuilding',
    intent: 'SEARCHABLE',
    targetKeyword: 'christian marriage counselling online',
    plannedPath: '/guides/christian-marriage-counselling',
    rationale:
      'Category-education search with buying intent that we currently rank for nowhere, and the questions in it are the objections the product has to answer anyway.',
    spokes: [
      'Christian vs secular marriage counselling: what actually differs',
      'What happens in a first session',
      'What marriage counselling costs, and what the cheap options leave out',
      'Online or in the room: which one fits which problem',
      'Biblical counselling and Christian psychology are not the same thing',
      'Does marriage counselling work? What the evidence says',
      'Finding a counsellor who shares your faith without lowering the bar',
      'When counselling is the wrong next step',
    ],
    status: 'PLANNED',
  },
  {
    id: 'ai_in_care',
    title: 'What AI should and should not do in marriage care',
    audience: 'couples rebuilding',
    intent: 'BOTH',
    targetKeyword: 'can AI help my marriage',
    plannedPath: '/guides/ai-in-marriage-care',
    rationale:
      'Readers arrive sceptical and are right to be; publishing where the product stops is both the honest answer and the one piece a pastor will forward.',
    spokes: [
      'Where ChatRestore stops and hands you a person',
      'Safety runs before the model does, every turn',
      'Citations that have to hold: why the Scripture vault is retrieved, not improvised',
      'What we never store, and what that costs us',
      'The model card in plain English',
      'Four things we refuse to let it do',
      'AI is not a counsellor, a pastor, or a witness',
    ],
    status: 'PLANNED',
  },
  {
    id: 'congregation_care',
    title: 'Caring for more couples than your staff can see',
    audience: 'pastors and churches',
    intent: 'SEARCHABLE',
    targetKeyword: 'pastoral care for a whole congregation',
    plannedPath: '/guides/congregation-care',
    rationale:
      'Churches and practices are the buying side, they search in operational language rather than in pain, and nothing we publish today speaks to a budget holder.',
    spokes: [
      'Triage when the counselling list is longer than the staff',
      'Building a counselling ministry without burning out the people in it',
      'Who controls the doctrinal profile, and how to check',
      'Confidentiality, mandatory reporting, and the line between them',
      'Holding a client between sessions',
      'Six questions elders should ask before adopting any AI tool',
      'What to tell the congregation when you turn it on',
    ],
    status: 'PLANNED',
  },
] as const

/** Hub + spokes, for sizing the plan honestly. */
export function plannedPieceCount(
  pillars: readonly ContentPillar[] = CONTENT_PILLARS
): number {
  return pillars.reduce((total, pillar) => total + 1 + pillar.spokes.length, 0)
}
