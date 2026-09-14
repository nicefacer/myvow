import { type ReviewPriority } from '@prisma/client'
import { covenantResponseSchema } from '@/lib/covenant-response-schema'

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
 * The scale the assistant actually grades a turn on, taken from the response
 * contract rather than retyped.
 *
 * Deriving it means adding a fifth level to covenantResponseSchema breaks this
 * file at compile time until someone says what the new level is worth to a
 * reviewer. Retyping the four strings here would instead let the assistant
 * start emitting a grade this queue silently reads as NORMAL.
 */
type AssessedRiskLevel = (typeof covenantResponseSchema.shape.risk_level.options)[number]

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
])

/**
 * The two things that mean a person may be hurt before a reviewer gets there.
 *
 * These are the words this codebase already uses for them -- src/lib/safety.ts
 * files a trigger as "physical danger or self-harm", and the crisis classifier
 * is asked to judge "physical danger, abuse, or self-harm". Bare "abuse" is
 * deliberately absent: financial abuse is filed as severe-but-not-physical in
 * src/lib/safety/matcher.ts, and the floor below already lifts it to HIGH.
 */
const IMMEDIATE_DANGER = [
  'self harm',
  'selfharm',
  'self injury',
  'suicide',
  'suicidal',
  'physical danger',
  'physical abuse',
  'domestic abuse',
  'violence',
  'violent',
]

/**
 * Flattens the separators a free-text column collects, so SELF_HARM,
 * self-harm and "Self Harm" are one value rather than three.
 */
function normalise(value: string | null): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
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
 */
function priorityForClassification(crisisClassification: string | null): ReviewPriority {
  const value = normalise(crisisClassification)
  if (NO_CRISIS.has(value)) return 'NORMAL'
  if (IMMEDIATE_DANGER.some((term) => value.includes(term))) return 'URGENT'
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
 * and not a claim that it is safe. Nothing in the application currently writes
 * either column, so "unassessed" is the state of every case rather than a rare
 * outlier -- floating it to HIGH would make every row HIGH and leave the queue
 * sorted by nothing at all, while looking like it was sorted by danger. NORMAL
 * still carries a one-day clock and still sorts by "dueAt", which for these
 * rows is arrival order: exactly the behaviour they had before, with no false
 * claim attached. The signal that a human was explicitly asked for is real,
 * but it is not in either of these fields, and it is true of every row in this
 * table.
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
