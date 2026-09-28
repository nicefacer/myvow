/**
 * Weekly Check-In: the pure, client-safe half (dimensions, validation,
 * week arithmetic, trends). Server reads/writes live in ./weekly-check-in.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { z } from 'zod'

export const CHECK_IN_DIMENSIONS = [
  {
    key: 'emotionalStability',
    label: 'Emotional stability',
    question: 'How steady have your emotions been this week?',
  },
  {
    key: 'boundaryConsistency',
    label: 'Boundary consistency',
    question: 'How consistently have you held the boundaries you set?',
  },
  {
    key: 'communication',
    label: 'Communication',
    question: 'How calm and clear have your conversations been?',
  },
  {
    key: 'spiritualPractice',
    label: 'Prayer and scripture',
    question: 'How present have prayer and scripture been in your days?',
  },
  {
    key: 'hope',
    label: 'Hope',
    question: 'How hopeful do you feel about the road ahead?',
  },
] as const

export type CheckInDimension = (typeof CHECK_IN_DIMENSIONS)[number]['key']

export const SCORE_LABELS: Record<number, string> = {
  1: 'Struggling',
  2: 'Shaky',
  3: 'Holding on',
  4: 'Steady',
  5: 'Strong',
}

export const CHECK_IN_NOTE_MAX = 2000

const score = z.number().int().min(1).max(5)

export const checkInInputSchema = z
  .object({
    emotionalStability: score,
    boundaryConsistency: score,
    communication: score,
    spiritualPractice: score,
    hope: score,
    note: z.string().max(CHECK_IN_NOTE_MAX).optional().default(''),
  })
  .strict()

export type CheckInInput = z.input<typeof checkInInputSchema>

export type CheckInScores = Record<CheckInDimension, number>

export type CheckInView = CheckInScores & {
  id: string
  /** ISO date (YYYY-MM-DD) of the week's Monday. */
  weekStart: string
  note: string
  updatedAt: string
}

/** The Monday (UTC, midnight) of the week containing `at`. */
export function weekStartFor(at: Date): Date {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()))
  const isoDow = d.getUTCDay() === 0 ? 7 : d.getUTCDay()
  d.setUTCDate(d.getUTCDate() - (isoDow - 1))
  return d
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function averageScore(s: CheckInScores): number {
  const total = CHECK_IN_DIMENSIONS.reduce((sum, dim) => sum + s[dim.key], 0)
  return Math.round((total / CHECK_IN_DIMENSIONS.length) * 10) / 10
}

/**
 * Change per dimension from the previous check-in to the latest one.
 * `checkIns` is newest first. Null when there is nothing to compare.
 */
export function trendBetween(checkIns: CheckInScores[]): Record<CheckInDimension, number> | null {
  if (checkIns.length < 2) return null
  const [latest, previous] = checkIns
  const out = {} as Record<CheckInDimension, number>
  for (const dim of CHECK_IN_DIMENSIONS) out[dim.key] = latest[dim.key] - previous[dim.key]
  return out
}

export function formatCheckInContext(rows: (CheckInScores & { weekStart: string })[]): string {
  if (rows.length === 0) return ''
  const lines = rows.map((r) => {
    const parts = CHECK_IN_DIMENSIONS.map((d) => `${d.label} ${r[d.key]}/5`).join(', ')
    return `- Week of ${r.weekStart}: ${parts}`
  })
  const trend = trendBetween(rows)
  const moved = trend
    ? CHECK_IN_DIMENSIONS.filter((d) => trend[d.key] !== 0)
        .map((d) => `${d.label} ${trend[d.key] > 0 ? 'up' : 'down'} ${Math.abs(trend[d.key])}`)
        .join(', ')
    : ''
  return [
    "WEEKLY CHECK-IN (the user's own 1-5 self-ratings, newest first; use gently to tailor guidance, never quote numbers back as judgement):",
    ...lines,
    moved ? `Since the previous week: ${moved}.` : '',
  ]
    .filter(Boolean)
    .join('\n')
}
