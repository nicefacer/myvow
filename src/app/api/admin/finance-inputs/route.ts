import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import {
  draftToColumns,
  loadFinanceInputs,
  rowToAssumptions,
} from '@/lib/analytics/finance-inputs'

export const dynamic = 'force-dynamic'

/**
 * Entering the finance inputs behind burn rate and both margins.
 *
 * A new version is inserted and the old one retired -- never an update, for
 * the reason /api/admin/platform-fee gives: a report printed for a board
 * meeting has to stay reproducible after somebody revises the inputs, and
 * "what did we think our cloud bill was in March, and who changed it" needs
 * an answer.
 *
 * ADMIN and SUPER_ADMIN only. These values set runway, gross margin and the
 * LTV:CAC ratio, and the cash balance is the single most sensitive figure on
 * the surface.
 */

/**
 * Dollars and percentages, as typed off an invoice or a bank statement.
 *
 * The upper bounds are typo guards, not policy. The database carries the same
 * bounds as CHECK constraints, because a wrong figure here does not look
 * broken on the page -- it quietly moves every margin. 1e9 is a billion
 * dollars a month; past that it is a mistyped field, not a cost.
 */
const MAX_MONTHLY = 1_000_000_000

const draftSchema = z.object({
  cashOnHand: z.number().finite().min(0).max(MAX_MONTHLY),
  monthlyInfrastructure: z.number().finite().min(0).max(MAX_MONTHLY),
  monthlyTooling: z.number().finite().min(0).max(MAX_MONTHLY),
  monthlyMarketingSpend: z.number().finite().min(0).max(MAX_MONTHLY),
  monthlyProfessionalServices: z.number().finite().min(0).max(MAX_MONTHLY),
  // Per conversation, so a dollar is already an extreme figure; $100 is the
  // guard against a cents-vs-dollars mix-up.
  aiCostPerConversation: z.number().finite().min(0).max(100),
  payrollSalesMarketingSharePercent: z.number().finite().min(0).max(100),
  physicalGoodsCogsRatioPercent: z.number().finite().min(0).max(100),
  supplierPaymentTermDays: z.number().int().min(0).max(365),
  note: z.string().max(300).optional(),
})

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  // By session id, not email: the email column is identity data, read only
  // through src/lib/identity.ts.
  const sessionUserId = (session?.user as { id?: unknown } | undefined)?.id
  if (typeof sessionUserId !== 'string' || !sessionUserId) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const user = await prisma.user.findUnique({
    where: { id: sessionUserId },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { user }
}

export async function GET() {
  const guard = await requireAdmin()
  if (guard.error) return guard.error

  const [current, history] = await Promise.all([
    loadFinanceInputs(),
    prisma.financeInputSet.findMany({
      orderBy: { effectiveFrom: 'desc' },
      take: 20,
    }),
  ])

  return NextResponse.json({
    assumptions: current.assumptions,
    source: current.source,
    usingDefaults: current.source === null,
    history: history.map((row) => ({
      id: row.id,
      effectiveFrom: row.effectiveFrom,
      retiredAt: row.retiredAt,
      note: row.note,
      changedByUserId: row.changedByUserId,
      assumptions: rowToAssumptions(row),
    })),
  })
}

export async function POST(req: Request) {
  const guard = await requireAdmin()
  if (guard.error) return guard.error
  const user = guard.user

  const parsed = draftSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Check the figures: every cost is a positive amount, and the two shares are percentages from 0 to 100.' },
      { status: 400 }
    )
  }

  const { note, ...draft } = parsed.data
  const columns = draftToColumns(draft)

  const previous = await loadFinanceInputs()

  const created = await prisma.$transaction(async (tx) => {
    // Serialise changes, as the platform-fee route does: without this, two
    // admins saving at once would each retire the old row and each insert a
    // new one, leaving two live versions. The partial unique index added in
    // the migration is the backstop; this is what stops the second save
    // failing noisily instead of waiting its turn.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'finance-input-set'}))`
    await tx.financeInputSet.updateMany({
      where: { retiredAt: null },
      data: { retiredAt: new Date() },
    })
    return tx.financeInputSet.create({
      data: {
        ...columns,
        effectiveFrom: new Date(),
        changedByUserId: user.id,
        note: note ?? null,
      },
    })
  })

  // Which figures moved, so the audit row answers "who changed the cloud bill"
  // rather than only "somebody saved the inputs".
  const before = previous.assumptions
  const after = rowToAssumptions(created)
  const changes: Record<string, { old?: unknown; new?: unknown }> = {}
  for (const key of Object.keys(after) as Array<keyof typeof after>) {
    if (before[key] !== after[key]) {
      changes[key] = { old: before[key], new: after[key] }
    }
  }

  await logAudit({
    userId: user.id,
    action: previous.source === null ? 'CREATE' : 'UPDATE',
    entity: 'FinanceInputSet',
    entityId: created.id,
    changes,
  })

  return NextResponse.json({ id: created.id, assumptions: after }, { status: 201 })
}
