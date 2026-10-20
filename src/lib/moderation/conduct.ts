/**
 * The conduct track (plan task C2, amendment M3).
 *
 * Abuse, bullying, stalking, insults, provocation, incitement, false
 * accusations, name-calling, antisemitic and tribal abuse: the owner's list,
 * which section 5a of the terms carries in full. What it costs somebody is
 * their place here -- a warning, a restriction, or removal -- applied by a
 * named human, every time.
 *
 * WHAT IT NEVER COSTS THEM IS MONEY, and that is the whole architecture of
 * this module. It shares no column, no function and no import with the money
 * system. A report cannot change a refund figure, a payout, or who wins a
 * dispute; a dispute is decided on the evidence of the work and nothing else.
 *
 * The reason, which the owner accepted: if conduct could void a refund, an
 * accusation becomes a bargaining chip in every disagreement. A seller losing
 * a claim gains a reason to report the buyer; a buyer who wants free work
 * gains a reason to provoke a reply they can report. That is precisely the
 * trick this programme exists to block, and linking the two tracks would have
 * manufactured it. __tests__/conduct-separation.test.ts asserts the separation
 * at the import level, so it survives the next person in a hurry.
 *
 * Nothing here is automatic. The community's AI moderation agent already flags
 * posts for a human (src/lib/community/moderation.ts); this is the same shape
 * for conduct between two people doing business, and the deciding is still a
 * person's.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { notifyAdmins, notifyUser } from '@/lib/notifications/emit'

const DETAIL_MIN = 20
const DETAIL_MAX = 4_000
const REASON_MIN = 10
const REASON_MAX = 2_000

export type ConductActionKind = 'WARNING' | 'RESTRICTION' | 'REMOVAL'

export class ConductRefused extends Error {
  readonly status: number
  readonly code: 'BAD_DETAIL' | 'NOT_FOUND' | 'SELF' | 'ALREADY_DECIDED' | 'NOT_ALLOWED'

  constructor(code: ConductRefused['code'], status: number, message: string) {
    super(message)
    this.name = 'ConductRefused'
    this.code = code
    this.status = status
  }
}

/**
 * Somebody reports how another person behaved.
 *
 * The report is recorded and a human is told. It changes nothing else: no
 * money moves, no claim is affected, and the person reported is not told
 * automatically -- a report is not itself a finding, and telling them before
 * anybody has read it is how a report becomes retaliation.
 */
export async function reportConduct(input: {
  reporterUserId: string
  aboutUserId: string
  detail: string
  contextKind?: string | null
  contextId?: string | null
  now?: Date
}): Promise<{ reportId: string }> {
  const detail = input.detail.trim()
  if (detail.length < DETAIL_MIN || detail.length > DETAIL_MAX) {
    throw new ConductRefused(
      'BAD_DETAIL',
      400,
      `Say what happened, between ${DETAIL_MIN} and ${DETAIL_MAX} characters. A person reads this.`
    )
  }
  if (input.reporterUserId === input.aboutUserId) {
    throw new ConductRefused('SELF', 400, 'You cannot report yourself.')
  }
  const about = await prisma.user.findUnique({ where: { id: input.aboutUserId }, select: { id: true } })
  if (!about) throw new ConductRefused('NOT_FOUND', 404, 'We could not find that person.')

  const report = await prisma.conductReport.create({
    data: {
      reporterUserId: input.reporterUserId,
      aboutUserId: input.aboutUserId,
      contextKind: input.contextKind ?? null,
      contextId: input.contextId ?? null,
      encryptedDetail: encryptToBytes(detail),
      keyVersion: PHI_KEY_VERSION,
      ...(input.now ? { createdAt: input.now } : {}),
    },
    select: { id: true },
  })

  await notifyAdmins({
    severity: 'ACTION',
    title: 'A conduct report needs reading',
    message:
      'Somebody has reported how another person behaved. It is decided on its own, by a person, and it ' +
      'cannot change any refund, payout or dispute -- those are decided on the evidence of the work.',
    link: '/admin/conduct',
  })
  // No detail, no identities: a conduct report is not log material.
  console.info('[conduct] a report was filed', { reportId: report.id })
  return { reportId: report.id }
}

export type ConductQueueItem = {
  id: string
  reporterUserId: string
  aboutUserId: string
  contextKind: string | null
  contextId: string | null
  detail: string
  createdAt: Date
}

/**
 * The queue a moderator works, oldest first.
 *
 * Modelled on pendingForModerator() in the community: a list with the material
 * already decrypted for the person who has to read it, and nothing else.
 */
export async function pendingConductReports(
  user: { id: string; role: string },
  take = 100
): Promise<ConductQueueItem[]> {
  requireModerator(user)
  const rows = await prisma.conductReport.findMany({
    where: { status: 'OPEN' },
    orderBy: { createdAt: 'asc' },
    take,
    select: {
      id: true,
      reporterUserId: true,
      aboutUserId: true,
      contextKind: true,
      contextId: true,
      encryptedDetail: true,
      createdAt: true,
    },
  })
  return rows.map((r) => ({
    id: r.id,
    reporterUserId: r.reporterUserId,
    aboutUserId: r.aboutUserId,
    contextKind: r.contextKind,
    contextId: r.contextId,
    detail: open(r.encryptedDetail),
    createdAt: r.createdAt,
  }))
}

/**
 * A named human decides a report: an action, or none.
 *
 * `kind` omitted dismisses it. Either way the decision is recorded against the
 * person who made it, and the person reported is told what was decided --
 * after a human has read it, which is the point at which a report becomes a
 * finding they can answer.
 */
export async function decideConductReport(input: {
  reportId: string
  moderator: { id: string; role: string }
  outcome: string
  kind?: ConductActionKind
  /** For a restriction: when it ends. */
  expiresAt?: Date | null
  now?: Date
}): Promise<{ status: 'ACTIONED' | 'DISMISSED'; actionId: string | null }> {
  requireModerator(input.moderator)
  const now = input.now ?? new Date()
  const outcome = input.outcome.trim()
  if (outcome.length < REASON_MIN || outcome.length > REASON_MAX) {
    throw new ConductRefused(
      'BAD_DETAIL',
      400,
      `Say what you decided and why, between ${REASON_MIN} and ${REASON_MAX} characters. The person ` +
        'reported is shown it.'
    )
  }

  const report = await prisma.conductReport.findUnique({
    where: { id: input.reportId },
    select: { id: true, status: true, aboutUserId: true },
  })
  if (!report) throw new ConductRefused('NOT_FOUND', 404, 'That report no longer exists.')

  const status = input.kind ? 'ACTIONED' : 'DISMISSED'
  const decided = await prisma.conductReport.updateMany({
    where: { id: report.id, status: 'OPEN' },
    data: {
      status,
      reviewedByUserId: input.moderator.id,
      reviewedAt: now,
      encryptedOutcome: encryptToBytes(outcome),
      keyVersion: PHI_KEY_VERSION,
    },
  })
  if (decided.count === 0) {
    throw new ConductRefused('ALREADY_DECIDED', 409, 'Somebody has already decided this report.')
  }

  let actionId: string | null = null
  if (input.kind) {
    const action = await applyConductAction({
      userId: report.aboutUserId,
      kind: input.kind,
      reason: outcome,
      moderator: input.moderator,
      reportId: report.id,
      expiresAt: input.expiresAt ?? null,
      now,
    })
    actionId = action.actionId
  } else {
    await notifyUser(report.aboutUserId, {
      category: 'account',
      severity: 'INFO',
      title: 'A report about you was closed with no action',
      message:
        'Somebody raised a concern about how you behaved. A member of MyVow staff read it and decided it ' +
        'needed no action. Nothing has changed about your account, and nothing about your money: the two ' +
        'are decided separately.',
      area: 'settings',
    })
  }

  console.info('[conduct] a report was decided', { reportId: report.id, status, kind: input.kind ?? null })
  return { status, actionId }
}

/**
 * Applies a consequence: a warning, a restriction, or removal.
 *
 * The three section 5a names, and no fourth. There is deliberately no money
 * consequence available here -- not a fine, not a forfeited refund, not a
 * withheld payout -- because amendment M3 says conduct and money are separate
 * tracks, and an API that offered one would eventually be used.
 */
export async function applyConductAction(input: {
  userId: string
  kind: ConductActionKind
  reason: string
  moderator: { id: string; role: string }
  reportId?: string | null
  expiresAt?: Date | null
  now?: Date
}): Promise<{ actionId: string }> {
  requireModerator(input.moderator)
  const now = input.now ?? new Date()
  const reason = input.reason.trim()
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
    throw new ConductRefused('BAD_DETAIL', 400, 'A conduct action needs a reason the person can be shown.')
  }
  if (input.userId === input.moderator.id) {
    throw new ConductRefused('SELF', 400, 'You cannot action your own account.')
  }

  const action = await prisma.conductAction.create({
    data: {
      userId: input.userId,
      kind: input.kind,
      reportId: input.reportId ?? null,
      encryptedReason: encryptToBytes(reason),
      keyVersion: PHI_KEY_VERSION,
      appliedByUserId: input.moderator.id,
      appliedAt: now,
      expiresAt: input.kind === 'RESTRICTION' ? (input.expiresAt ?? null) : null,
    },
    select: { id: true },
  })

  await notifyUser(input.userId, {
    category: 'account',
    severity: 'ACTION',
    title:
      input.kind === 'WARNING'
        ? 'A warning about your conduct'
        : input.kind === 'RESTRICTION'
          ? 'Your account has been restricted'
          : 'Your account has been removed',
    message:
      `${reason}\n\n` +
      'This was decided by a member of MyVow staff under section 5a of the Terms. It does not change any ' +
      'refund, payout or dispute: money is decided on the evidence of the work, separately from this. ' +
      'If you think this is wrong, reply and ask for it to be reviewed.',
    area: 'settings',
  })
  console.info('[conduct] an action was applied', { actionId: action.id, kind: input.kind })
  return { actionId: action.id }
}

/** Lifts a restriction early, by name. */
export async function liftConductAction(input: {
  actionId: string
  moderator: { id: string; role: string }
  now?: Date
}): Promise<boolean> {
  requireModerator(input.moderator)
  const lifted = await prisma.conductAction.updateMany({
    where: { id: input.actionId, liftedAt: null },
    data: { liftedAt: input.now ?? new Date(), liftedByUserId: input.moderator.id },
  })
  return lifted.count === 1
}

/**
 * Whether somebody is under a live restriction or removal right now.
 *
 * For the surfaces that have to respect one -- posting, messaging, selling.
 * NOT for anything that moves money: a restricted seller still gets paid what
 * they have earned, and a restricted buyer still gets the refund they are owed.
 */
export async function activeConductActions(userId: string, now: Date = new Date()): Promise<ConductActionKind[]> {
  const rows = await prisma.conductAction.findMany({
    where: {
      userId,
      liftedAt: null,
      kind: { in: ['RESTRICTION', 'REMOVAL'] },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { kind: true },
  })
  return rows.map((r) => r.kind as ConductActionKind)
}

function requireModerator(user: { id: string; role: string }): void {
  if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    throw new ConductRefused('NOT_ALLOWED', 403, 'Only an administrator decides a conduct report.')
  }
}

function open(sealed: Uint8Array): string {
  try {
    return decryptFromBytes(Buffer.from(sealed))
  } catch {
    return '(this report could not be decrypted)'
  }
}
