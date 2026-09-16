import { type ReviewPriority } from '@prisma/client'
import { covenantResponseSchema } from '@/lib/covenant-response-schema'
import type { RiskLevel as SafetyRiskLevel } from '@/lib/safety'
import {
  EMERGENCY_SCREEN_CATEGORY,
  MARKETPLACE_MATCHING_CATEGORY,
} from '@/lib/escalation-categories'

/**
 * How a queued request is ranked against the others, and by when it is owed.
 *
 * The queue used to be worked oldest-first. The assistant has already read the
 * case by the time anyone asks for a human, so that ordering threw away the
 * only signal available and put a member in danger behind a member who asked
 * yesterday about a communication problem.
 *
 * Decided once, at the moment of the request, and then frozen on the row. This
 * module is not consulted again on read: a case that changed places in the
 * queue after a reviewer had planned their day around it would be worse than
 * the arrival ordering it replaced.
 */

/**
 * How long each tier may wait, in minutes.
 *
 * NORMAL is a day rather than "eventually". It is the floor of the queue, not
 * the part of it nobody looks at.
 */
export const SLA_MINUTES: Record<ReviewPriority, number> = {
  URGENT: 60,
  HIGH: 240,
  NORMAL: 1440,
}

/**
 * Worst first. Used to compare two readings of the same case, and it matches
 * the declaration order of the Postgres enum, so sorting a query by "priority"
 * and sorting in memory here cannot disagree.
 */
const RANK: Record<ReviewPriority, number> = { URGENT: 0, HIGH: 1, NORMAL: 2 }

function worseOf(a: ReviewPriority, b: ReviewPriority): ReviewPriority {
  return RANK[a] <= RANK[b] ? a : b
}

/**
 * The scale a grade in "CovenantCaseProfile.riskLevel" can be on, taken from
 * the places that define it rather than retyped.
 *
 * Deriving it means adding a fifth level breaks this file at compile time until
 * someone says what the new level is worth to a reviewer. Retyping the four
 * strings here would instead let a writer start emitting a grade this queue
 * silently reads as NORMAL -- the exact failure the derivation exists to stop.
 *
 * There are two vocabularies, not one, and they only happen to coincide:
 *
 *  - covenantResponseSchema.risk_level, the assistant's per-turn grade, which
 *    is what src/app/api/chatrestore/chat/route.ts actually persists today;
 *  - RiskLevel in src/lib/safety.ts, what analyzeSafetyRisk returns.
 *
 * Both are unioned in, so a fifth rung on EITHER one breaks the Record below.
 * Covering only the first would leave a future writer that sourced the grade
 * from analyzeSafetyRisk compiling clean against a level it cannot map.
 * Lowercased because the column stores the lowercase spelling (see the schema
 * comment on CovenantCaseProfile.riskLevel) and normalise() lowercases anyway.
 */
type AssessedRiskLevel =
  | (typeof covenantResponseSchema.shape.risk_level.options)[number]
  | Lowercase<SafetyRiskLevel>

const ASSESSED_RISK_PRIORITY: Record<AssessedRiskLevel, ReviewPriority> = {
  urgent: 'URGENT',
  high: 'HIGH',
  // The low two rungs are a positive judgement that this case is not
  // dangerous, so they add nothing to an ordinary request's standing.
  moderate: 'NORMAL',
  low: 'NORMAL',
}

/**
 * Values that say, in so many words, that there was no crisis.
 *
 * This list is what keeps the floor below from swallowing the whole queue. A
 * column where every value means danger sorts nothing.
 */
const NO_CRISIS = new Set([
  '',
  'none',
  'none detected',
  'no',
  'no crisis',
  'not a crisis',
  'n/a',
  'na',
  'not applicable',
  'null',
  'nil',
  // The chat prompt's routing category (src/lib/ai-prompt-config.ts). It
  // means "offer this person a counsellor" and is emitted for a plain request
  // to talk to a human as often as for anything grave, so reading it as a
  // crisis would float every help-seeker to HIGH and sort nothing. The grave
  // cases it also covers carry their own weight through risk_level, which the
  // model grades on the same turn, and the worse of the two wins.
  normalise(MARKETPLACE_MATCHING_CATEGORY),
])

/**
 * The labels that mean a person may be hurt before a reviewer gets there.
 *
 * These are the words this codebase already uses for them -- src/lib/safety.ts
 * files a trigger as "physical danger or self-harm", and the crisis classifier
 * is asked to judge "physical danger, abuse, or self-harm". Bare "abuse" is
 * deliberately absent: financial abuse is filed as severe-but-not-physical in
 * src/lib/safety/matcher.ts, and the floor below already lifts it to HIGH.
 *
 * Matched WHOLE, never as a substring of the value. Substring matching read the
 * word and not the sentence, and this column can hold a sentence:
 *
 *   "I'm glad there is no violence in your marriage"  -> contains "violence"
 *   "a difficult but non-violent argument"            -> contains "violent"
 *   "we talked about suicide in her family's history" -> contains "suicide"
 *
 * All three are the assistant saying the danger is ABSENT, and all three
 * reached the 60-minute tier. A flooded URGENT tier is worse than no triage at
 * all: the SLA stops being meetable, reviewers learn the top of the queue is
 * noise, and the top of the queue is where the danger actually is. An urgent
 * label that nobody thought to list here still lands on the HIGH floor below,
 * so the cost of this set being incomplete is one tier, not silence.
 */
const IMMEDIATE_DANGER = new Set([
  'self harm',
  'selfharm',
  'self injury',
  'suicide',
  'suicidal',
  'suicide risk',
  'suicidal ideation',
  'physical danger',
  'immediate danger',
  'imminent danger',
  'physical abuse',
  'physical violence',
  'domestic abuse',
  'domestic violence',
  'intimate partner violence',
  'violence',
  'violent',
  // The chat prompt's emergency category (src/lib/ai-prompt-config.ts): the
  // model is told to emit it exactly when it sees physical danger or abuse,
  // and the route locks the conversation on it. It is a known label, not
  // prose, so it belongs in the exact-match set rather than on the HIGH floor.
  normalise(EMERGENCY_SCREEN_CATEGORY),
])

/**
 * Reduces a free-text value to the one spelling the sets above are written in,
 * so SELF_HARM, self-harm and "Self Harm" are one value rather than three.
 *
 * The trailing full stop matters because the sets are matched whole: a
 * classifier that wrote "None detected." rather than "none detected" would
 * otherwise miss the benign set and land on the HIGH floor, which is the same
 * flooding failure in the other direction.
 */
function normalise(value: string | null): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!]+$/, '')
    .trim()
}

/**
 * What a crisis classification is worth.
 *
 * The important line is the last one. This column has no controlled
 * vocabulary -- it is a nullable String, and the only writer this repository
 * ever had put a sentence of the assistant's own prose in it -- so a value
 * nobody can map is the normal case, not the exception. Reading an unmapped
 * value as "no crisis" would be reading the absence of a mapping as the
 * absence of danger. Something was filed here under the name crisis; that
 * outranks a request with nothing filed at all, and a reviewer can see in
 * seconds what it actually said.
 *
 * URGENT, by contrast, is reserved for a value that IS one of the known labels
 * and not merely a sentence containing one. Prose about danger -- including
 * prose saying there is none -- is exactly what the HIGH floor is for.
 */
function priorityForClassification(crisisClassification: string | null): ReviewPriority {
  const value = normalise(crisisClassification)
  if (NO_CRISIS.has(value)) return 'NORMAL'
  if (IMMEDIATE_DANGER.has(value)) return 'URGENT'
  return 'HIGH'
}

/**
 * The tier a request enters the queue at.
 *
 * The two fields are snapshots written by different turns and can disagree.
 * The worse of the two wins: under-reading danger costs a person, over-reading
 * it costs a reviewer ten minutes.
 *
 * A case with neither field set lands at NORMAL, which is a deliberate choice
 * and not a claim that it is safe. Floating an unassessed case to HIGH is only
 * worth doing when unassessed is rare: while it was the state of every row it
 * would have made every row HIGH and left the queue sorted by nothing at all,
 * while looking like it was sorted by danger. NORMAL still carries a one-day
 * clock and still sorts by "dueAt", which for these rows is arrival order:
 * exactly the behaviour they had before, with no false claim attached.
 *
 * REVISIT THIS. The premise has already moved: "riskLevel" is now written on
 * every personal-support turn by src/app/api/chatrestore/chat/route.ts, so an
 * unassessed case is no longer the norm. It is a member who asked for a person
 * without the assistant ever grading them -- a row created before that writer
 * landed, or a case profile opened and never talked to. Once the old rows have
 * aged out of the queue, an unassessed case is a genuine outlier and arguably
 * the one most worth floating, because nobody has looked at it at all.
 * "crisisClassification" is still written by nothing; see the report on this
 * change for why narrowing its source belongs in its own task.
 */
export function priorityFor(input: {
  riskLevel: string | null
  crisisClassification: string | null
}): ReviewPriority {
  const fromRisk = normalise(input.riskLevel)
  const risk = Object.prototype.hasOwnProperty.call(ASSESSED_RISK_PRIORITY, fromRisk)
    ? ASSESSED_RISK_PRIORITY[fromRisk as AssessedRiskLevel]
    : 'NORMAL'

  return worseOf(risk, priorityForClassification(input.crisisClassification))
}

/**
 * The deadline for a request, counted from when the member asked rather than
 * from now. A clock started at write time would reset every time the row was
 * touched, and the number staff need is how long this person has been waiting.
 *
 * Returns a new Date; the caller's is not modified.
 */
export function dueAtFor(priority: ReviewPriority, from: Date): Date {
  return new Date(from.getTime() + SLA_MINUTES[priority] * 60_000)
}
