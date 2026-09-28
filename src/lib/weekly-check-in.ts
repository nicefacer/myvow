/**
 * Weekly Check-In: a member's private, once-a-week self-assessment from the
 * journal. Five 1-5 scores plus an optional sealed note, one row per member
 * per week (weekStart = that week's Monday, UTC). Saving again in the same
 * week updates that week's row rather than adding another.
 *
 * weekly_check_ins is owner-only under Postgres RLS (migration
 * 20260928180000_weekly_check_ins), so every read and write here goes
 * through withRls with the member's own id.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { withRls } from '@/lib/rls'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import {
  checkInInputSchema,
  formatCheckInContext,
  isoDate,
  weekStartFor,
  type CheckInView,
} from './weekly-check-in-shared'

export * from './weekly-check-in-shared'

type Row = {
  id: string
  weekStart: Date
  emotionalStability: number
  boundaryConsistency: number
  communication: number
  spiritualPractice: number
  hope: number
  encryptedNote: Uint8Array | null
  updatedAt: Date
}

function toView(row: Row): CheckInView {
  let note = ''
  if (row.encryptedNote && row.encryptedNote.length > 0) {
    note = decryptFromBytes(Buffer.from(row.encryptedNote))
  }
  return {
    id: row.id,
    weekStart: isoDate(row.weekStart),
    emotionalStability: row.emotionalStability,
    boundaryConsistency: row.boundaryConsistency,
    communication: row.communication,
    spiritualPractice: row.spiritualPractice,
    hope: row.hope,
    note,
    updatedAt: row.updatedAt.toISOString(),
  }
}

export class CheckInValidationError extends Error {}

/** Saves (or updates) this week's check-in for the member. */
export async function saveWeeklyCheckIn(
  userId: string,
  role: string,
  raw: unknown,
  now: Date = new Date()
): Promise<CheckInView> {
  const parsed = checkInInputSchema.safeParse(raw)
  if (!parsed.success) {
    throw new CheckInValidationError(parsed.error.issues[0]?.message ?? 'Invalid check-in.')
  }
  const { note, ...scores } = parsed.data
  const trimmed = note.trim()
  const sealed = trimmed ? encryptToBytes(trimmed) : null
  const weekStart = weekStartFor(now)
  const row = await withRls(userId, role, (tx) =>
    tx.weeklyCheckIn.upsert({
      where: { userId_weekStart: { userId, weekStart } },
      create: { userId, weekStart, ...scores, encryptedNote: sealed, keyVersion: PHI_KEY_VERSION },
      update: { ...scores, encryptedNote: sealed, keyVersion: PHI_KEY_VERSION },
    })
  )
  return toView(row)
}

/** The member's most recent check-ins, newest first. */
export async function listWeeklyCheckIns(userId: string, role: string, take = 8): Promise<CheckInView[]> {
  const rows = await withRls(userId, role, (tx) =>
    tx.weeklyCheckIn.findMany({
      where: { userId },
      orderBy: { weekStart: 'desc' },
      take: Math.max(1, Math.min(take, 52)),
    })
  )
  return rows.map(toView)
}

/**
 * A short, scores-only summary for the ChatRestore system prompt, so the
 * guidance can reflect how the member says her weeks are going. The private
 * note is never included. Returns '' when there is nothing to say or the
 * read fails -- this is context, never a reason to fail a chat turn.
 */
export async function checkInPromptContext(userId: string, role: string): Promise<string> {
  try {
    const rows = await listWeeklyCheckIns(userId, role, 4)
    return formatCheckInContext(rows)
  } catch {
    return ''
  }
}

