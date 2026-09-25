/**
 * Briefing requests from the public /church page.
 *
 * The page's form once had no action and no handler: a pastor typed a name,
 * an email and an attendance figure, pressed the button, and the data was
 * dropped in the browser with nobody contacted. This module is what the form
 * now reaches, through POST /api/church/briefing-requests.
 *
 * What the form accepts and what the person is told at collection live in
 * briefing-request-schema.ts, which the client form also imports; they are
 * re-exported here so the route has one import. This half stores a request
 * and enforces how much a single address may send.
 *
 * Nobody is emailed. There is no configured staff-notification mechanism for
 * church leads in this codebase, and the one existing inquiry mailer
 * (src/app/api/chatrestore/contact) depends on MYVOW_CONTACT_TO, which is
 * blank in .env.example. Requests are read by platform admins at
 * /admin/church-briefings. The privacy notice says exactly that much and no more.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { BriefingRequestInput } from '@/lib/church/briefing-request-schema'

export {
  briefingRequestSchema,
  BRIEFING_PRIVACY_NOTICE,
  BRIEFING_PRIVACY_NOTICE_VERSION,
  MAX_WEEKLY_ATTENDANCE,
  type BriefingRequestInput,
} from '@/lib/church/briefing-request-schema'

/**
 * Requests one address may send in DURABLE_WINDOW_MS. Durable because the
 * in-memory limiter in src/lib/rate-limit.ts is per process: behind more than
 * one instance, or after a restart, it forgets. This one reads the table.
 */
export const DURABLE_LIMIT_PER_EMAIL = 3
export const DURABLE_WINDOW_MS = 24 * 60 * 60 * 1000

export type RecordResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'rate_limited' }

/**
 * Stores a validated request, unless this address has already sent the
 * durable limit within the window.
 *
 * The count and the insert are not one atomic step, so two simultaneous
 * requests at the limit can both land. That is acceptable for a lead form:
 * the cost is one extra row, and the per-IP limiter in the route bounds how
 * often that can happen.
 */
export async function recordBriefingRequest(
  input: BriefingRequestInput,
  now: Date = new Date()
): Promise<RecordResult> {
  const recent = await prisma.churchBriefingRequest.count({
    where: {
      email: input.email,
      createdAt: { gt: new Date(now.getTime() - DURABLE_WINDOW_MS) },
    },
  })
  if (recent >= DURABLE_LIMIT_PER_EMAIL) return { ok: false, reason: 'rate_limited' }

  const row = await prisma.churchBriefingRequest.create({
    data: {
      leaderName: input.leaderName,
      email: input.email,
      churchName: input.churchName ?? null,
      weeklyAttendance: input.weeklyAttendance,
      privacyNoticeVersion: input.privacyNoticeVersion,
    },
    select: { id: true },
  })
  return { ok: true, id: row.id }
}
