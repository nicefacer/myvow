/**
 * Routes out for a balance below the floor (money-safety core, spec A6).
 *
 * The minimum withdrawal is $100, which on its own is a trap: a seller holding
 * $40 of cleared sales could not reach their own money, possibly ever. The
 * $100 floor governs the seller's OWN withdraw control, not whether their money
 * is reachable at all. There are three routes out, and none is a path around
 * the human gate: each ends as an ordinary REQUESTED payout, so each still goes
 * through the automatic Stripe check and a named administrator's authorisation
 * before a single dollar moves (and only the Friday run ever transfers).
 *
 *   1. Account closure / 2. Admin-initiated payout  adminInitiatedPayout
 *   3. Dormancy sweep                               sweepDormantBalances
 *
 * Both call claimWithdrawal with the window and the floor off. That is the one
 * money-critical claim (the locked balance read and the debit, requests.ts);
 * nothing here re-implements it.
 *
 * DORMANCY POLICY.
 *   Dormant: the seller's FIAT wallet holds an available balance and its most
 *   recent ledger entry of any kind (a sale, a withdrawal, a return, an
 *   adjustment) is at least MONEY_DORMANT_DAYS old, measured on the entry's
 *   availableAt. Any activity at all therefore resets dormancy by itself,
 *   including a withdrawal made after the notice, with no state to clear.
 *   Notice first: a dormant seller is sent an in-app and email notice and a
 *   DORMANCY_NOTICE audit row is written (createdAt = the run's instant). The
 *   row is the record the sweep relies on, and it is written only after the
 *   notice has verifiably been stored, so a notice that never reached the
 *   seller can never license a sweep.
 *   Sweep only when a CURRENT notice is MONEY_DORMANT_NOTICE_DAYS old. Current
 *   means issued at or after the seller's latest activity: a notice from before
 *   the seller last did anything is stale and a fresh one is sent instead.
 *   Idempotent: a second run inside the notice window finds the current notice,
 *   sends nothing and sweeps nothing. After a sweep the balance is claimed, so
 *   the seller is no longer a candidate.
 *   A seller with no ready payout destination is left alone (a payout could not
 *   be made, so a notice promising one would be false).
 *   The sweep does not forfeit anything: it queues the seller's own money for
 *   payout to the seller's own account, subject to the same two gates.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { notifyUser } from '@/lib/notifications/emit'
import { payoutDestination } from '@/lib/shop/payouts'
import { REJECTION_REASON_MAX } from './authorise'
import { claimWithdrawal } from './requests'

const DAY_MS = 86_400_000

/** The shortest reason an administrator may give for initiating a payout. */
export const INITIATION_REASON_MIN = 10

/** The audit action that records a dormancy notice (see DORMANCY POLICY). */
export const DORMANCY_NOTICE_ACTION = 'DORMANCY_NOTICE'
const NOTICE_ENTITY = 'SellerWallet'
const NOTICE_TITLE = 'Your MyVow balance is inactive'

/** Default number of sellers a single sweep acts on. */
const DEFAULT_SWEEP_LIMIT = 100

function wholeDaysInRange(raw: string | undefined, min: number, max: number, fallback: number): number {
  // Digits only: "365.5", "1e3" and "-5" are not whole numbers of days.
  const text = (raw ?? '').trim()
  if (!/^[0-9]+$/.test(text)) return fallback
  const v = Number.parseInt(text, 10)
  return v >= min && v <= max ? v : fallback
}

/** Days without any ledger activity before a balance is dormant. MONEY_DORMANT_DAYS, 90 to 1095, default 365. */
export function dormantDays(env: NodeJS.ProcessEnv = process.env): number {
  return wholeDaysInRange(env.MONEY_DORMANT_DAYS, 90, 1095, 365)
}

/** Days between the notice and the sweep. MONEY_DORMANT_NOTICE_DAYS, 7 to 90, default 30. */
export function dormantNoticeDays(env: NodeJS.ProcessEnv = process.env): number {
  return wholeDaysInRange(env.MONEY_DORMANT_NOTICE_DAYS, 7, 90, 30)
}

export interface AdminInitiatedPayoutInput {
  sellerUserId: string
  adminUserId: string
  /** Why (for example account closure): 10 to REJECTION_REASON_MAX characters, stored whole in the ledger note. */
  reason: string
  now?: Date
}

/**
 * An administrator queues a seller's entire available balance for payout,
 * whatever its size and whatever day it is. The payout lands REQUESTED, exactly
 * as a seller's own request does: it still needs the Stripe check and a named
 * administrator's authorisation. The only separation enforced is against
 * self-benefit: authorisePayout refuses the seller, and the initiator is
 * refused here when they are the seller, so nobody moves their own money past
 * the floor. It does not require a different administrator to authorise than
 * initiated (the owner asked for a human gate, not for two people).
 */
export async function adminInitiatedPayout(input: AdminInitiatedPayoutInput): Promise<{ payoutId: string }> {
  const reason = input.reason.trim()
  if (reason.length < INITIATION_REASON_MIN || reason.length > REJECTION_REASON_MAX) {
    throw new HttpError(400, `A payout needs a reason of ${INITIATION_REASON_MIN} to ${REJECTION_REASON_MAX} characters.`)
  }
  if (input.sellerUserId === input.adminUserId) {
    throw new HttpError(403, 'You cannot initiate a payout of your own balance. Another administrator must.')
  }
  const { payoutId } = await claimWithdrawal({
    userId: input.sellerUserId,
    requestedCents: null,
    now: input.now ?? new Date(),
    enforceWindow: false,
    enforceFloor: false,
    initiatedByUserId: input.adminUserId,
    reason,
  })
  return { payoutId }
}

export interface SweepOptions {
  now?: Date
  /** The most sellers one run acts on (notices plus sweeps), most dormant first. Default 100. */
  limit?: number
  /** Restrict the run to these sellers. An empty list sweeps nobody. Omitted means every seller. */
  sellerUserIds?: readonly string[]
}

interface Candidate {
  sellerUserId: string
  availableCents: number
  lastActivity: Date
}

/** Sellers with an available FIAT balance and no ledger activity since `dormantBefore`, most dormant first. */
async function dormantCandidates(now: Date, dormantBefore: Date, only: readonly string[] | undefined): Promise<Candidate[]> {
  const scope = only ? Prisma.sql`AND "sellerUserId" IN (${Prisma.join(only)})` : Prisma.empty
  // ISO strings cast to timestamptz: unambiguous whatever the session zone.
  const rows = await prisma.$queryRaw<Array<{ sellerUserId: string; available: bigint; lastActivity: Date }>>`
    SELECT "sellerUserId",
           SUM(CASE WHEN "availableAt" <= ${now.toISOString()}::timestamptz THEN "amountCents" ELSE 0 END)::bigint AS available,
           MAX("availableAt") AS "lastActivity"
    FROM shop_seller_ledger
    WHERE "walletKind" = 'FIAT' ${scope}
    GROUP BY "sellerUserId"
    HAVING SUM(CASE WHEN "availableAt" <= ${now.toISOString()}::timestamptz THEN "amountCents" ELSE 0 END) > 0
       AND MAX("availableAt") <= ${dormantBefore.toISOString()}::timestamptz
    ORDER BY MAX("availableAt") ASC, "sellerUserId" ASC
  `
  return rows.map((r) => ({ sellerUserId: r.sellerUserId, availableCents: Number(r.available), lastActivity: r.lastActivity }))
}

/** The instant of each seller's latest dormancy notice. */
async function latestNotices(sellerIds: string[]): Promise<Map<string, Date>> {
  const latest = new Map<string, Date>()
  if (sellerIds.length === 0) return latest
  const rows = await prisma.auditLog.findMany({
    where: { action: DORMANCY_NOTICE_ACTION, entity: NOTICE_ENTITY, entityId: { in: sellerIds } },
    select: { entityId: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  })
  for (const r of rows) if (r.entityId) latest.set(r.entityId, r.createdAt)
  return latest
}

const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' })

/**
 * Tell the seller, then record that they were told. notify() never throws and
 * reports nothing, so delivery is confirmed by the in-app notice count rising:
 * only then is the audit row written. Returns whether the notice was recorded.
 */
async function sendNotice(c: Candidate, now: Date, noticeDays: number, dormantDaysValue: number): Promise<boolean> {
  const sweepAfter = new Date(now.getTime() + noticeDays * DAY_MS)
  const where = { userId: c.sellerUserId, category: 'earnings', title: NOTICE_TITLE }
  const before = await prisma.notification.count({ where })
  await notifyUser(c.sellerUserId, {
    category: 'earnings',
    severity: 'ACTION',
    title: NOTICE_TITLE,
    message:
      `You have $${(c.availableCents / 100).toFixed(2)} in your MyVow wallet and there has been no activity on it for ${dormantDaysValue} days. ` +
      `If it stays untouched, on or after ${dateFormat.format(sweepAfter)} it will be queued for payout to your payout account ` +
      `(an administrator reviews every payout). Make a withdrawal, or contact support, if you would like to decide how it is paid.`,
    area: 'earnings',
  })
  if ((await prisma.notification.count({ where })) <= before) {
    console.error(`[money] dormancy notice for seller ${c.sellerUserId} was not stored; nothing recorded, it will be retried`)
    return false
  }
  await prisma.auditLog.create({
    data: {
      action: DORMANCY_NOTICE_ACTION,
      entity: NOTICE_ENTITY,
      entityId: c.sellerUserId,
      changes: JSON.stringify({
        balanceCents: c.availableCents,
        dormantDays: dormantDaysValue,
        noticeDays,
        sweepAfter: sweepAfter.toISOString(),
      }),
      createdAt: now,
    },
  })
  return true
}

/**
 * One pass of the dormancy sweep: notice the newly dormant, sweep those whose
 * notice period has elapsed. See DORMANCY POLICY above. A failure on one
 * seller is logged with its cause and does not stop the others.
 */
export async function sweepDormantBalances(opts: SweepOptions = {}): Promise<{ noticesSent: number; swept: number }> {
  const now = opts.now ?? new Date()
  const limit = opts.limit ?? DEFAULT_SWEEP_LIMIT
  if (!Number.isInteger(limit) || limit < 1) throw new HttpError(400, 'The sweep limit must be a whole number of at least 1.')
  const result = { noticesSent: 0, swept: 0 }
  if (opts.sellerUserIds && opts.sellerUserIds.length === 0) return result

  const days = dormantDays()
  const noticeDays = dormantNoticeDays()
  const candidates = await dormantCandidates(now, new Date(now.getTime() - days * DAY_MS), opts.sellerUserIds)
  const notices = await latestNotices(candidates.map((c) => c.sellerUserId))

  let acted = 0
  let unreachable = 0
  for (const c of candidates) {
    if (acted >= limit) break
    const noticedAt = notices.get(c.sellerUserId)
    // A notice from before the seller last did anything is stale: it does not count.
    const current = noticedAt !== undefined && noticedAt >= c.lastActivity
    const due = current && noticedAt.getTime() + noticeDays * DAY_MS <= now.getTime()
    if (current && !due) continue // noticed, and the period has not elapsed

    try {
      // Without a ready destination no payout can be made, so neither a notice
      // promising one nor a sweep would be honest.
      if (!(await payoutDestination(c.sellerUserId)).ready) {
        unreachable += 1
        continue
      }
      acted += 1
      if (!current) {
        if (await sendNotice(c, now, noticeDays, days)) result.noticesSent += 1
        continue
      }
      // The amount seen when selected, not "everything": a credit that arrives
      // in between is not swept, and a withdrawal in between is refused.
      await claimWithdrawal({
        userId: c.sellerUserId,
        requestedCents: c.availableCents,
        now,
        enforceWindow: false,
        enforceFloor: false,
        reason: `Dormancy sweep: no activity since ${dateFormat.format(c.lastActivity)}; notice given ${dateFormat.format(noticedAt)}.`,
      })
      result.swept += 1
    } catch (err) {
      console.error(`[money] dormancy sweep skipped seller ${c.sellerUserId}`, err)
    }
  }
  if (unreachable > 0) console.warn(`[money] dormancy sweep left ${unreachable} dormant balance(s) alone: no ready payout destination`)
  return result
}
