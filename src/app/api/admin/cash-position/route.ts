import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { measureBurnFromSnapshots } from '@/lib/analytics/finance-metrics'

export const dynamic = 'force-dynamic'

/**
 * Recording what the bank actually held on a date.
 *
 * This is the honest burn rate. The entered monthly costs say what burn should
 * be; the drop between two of these says what it was, and it cannot omit a
 * cost nobody remembered to enter. Nothing in MyVow can read a bank balance,
 * so an administrator types it.
 *
 * Correctable rather than append-only, unlike the event logs elsewhere in this
 * schema: a mistyped balance is a typo, not a decision, and freezing it would
 * leave a wrong runway on the page permanently. Every write lands in the audit
 * log instead, which is where the trail lives.
 *
 * ADMIN and SUPER_ADMIN only.
 */

const bodySchema = z.object({
  /** ISO date, the day the balance was READ, not the day it was typed. */
  observedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-10-30.'),
  cashOnHand: z.number().finite().min(0).max(1_000_000_000),
  note: z.string().max(300).optional(),
})

async function requireAdmin() {
  const session = await getServerSession(authOptions)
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

/** Midnight UTC for a plain date, so a reading never drifts across a day. */
function toUtcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`)
}

export async function GET() {
  const guard = await requireAdmin()
  if (guard.error) return guard.error

  const snapshots = await prisma.cashPositionSnapshot.findMany({
    orderBy: { observedOn: 'desc' },
    take: 24,
    select: { id: true, observedOn: true, cashOnHandCents: true, note: true },
  })

  return NextResponse.json({
    snapshots: snapshots.map((s) => ({
      id: s.id,
      observedOn: s.observedOn,
      cashOnHand: s.cashOnHandCents / 100,
      note: s.note,
    })),
    // The same arithmetic the report uses, so the entry panel can show the
    // effect of a reading the moment it is saved.
    measured: measureBurnFromSnapshots(snapshots),
  })
}

export async function POST(req: Request) {
  const guard = await requireAdmin()
  if (guard.error) return guard.error
  const user = guard.user

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Check the date and the balance.' },
      { status: 400 }
    )
  }

  const observedOn = toUtcDate(parsed.data.observedOn)
  if (Number.isNaN(observedOn.getTime())) {
    return NextResponse.json({ error: 'That is not a real date.' }, { status: 400 })
  }
  // A balance cannot be read from the future, and a reading dated ahead would
  // sit at the end of the series and invert the measured burn.
  if (observedOn.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    return NextResponse.json(
      { error: 'A balance cannot be read from a future date.' },
      { status: 400 }
    )
  }

  const cashOnHandCents = Math.round(parsed.data.cashOnHand * 100)
  const existing = await prisma.cashPositionSnapshot.findUnique({ where: { observedOn } })

  // One reading per day: re-entering that date corrects it rather than adding
  // a second balance, because two balances for one date would make the burn
  // between any two dates ambiguous.
  const saved = await prisma.cashPositionSnapshot.upsert({
    where: { observedOn },
    create: {
      observedOn,
      cashOnHandCents,
      recordedByUserId: user.id,
      note: parsed.data.note ?? null,
    },
    update: {
      cashOnHandCents,
      recordedByUserId: user.id,
      note: parsed.data.note ?? null,
    },
  })

  await logAudit({
    userId: user.id,
    action: existing ? 'UPDATE' : 'CREATE',
    entity: 'CashPositionSnapshot',
    entityId: saved.id,
    changes: existing
      ? {
          cashOnHandCents: { old: existing.cashOnHandCents, new: cashOnHandCents },
        }
      : { cashOnHandCents: { new: cashOnHandCents } },
  })

  return NextResponse.json(
    {
      id: saved.id,
      observedOn: saved.observedOn,
      cashOnHand: saved.cashOnHandCents / 100,
      corrected: Boolean(existing),
    },
    { status: existing ? 200 : 201 }
  )
}

export async function DELETE(req: Request) {
  const guard = await requireAdmin()
  if (guard.error) return guard.error
  const user = guard.user

  const id = new URL(req.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Which reading?' }, { status: 400 })

  const existing = await prisma.cashPositionSnapshot.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: 'No such reading.' }, { status: 404 })

  await prisma.cashPositionSnapshot.delete({ where: { id } })

  await logAudit({
    userId: user.id,
    action: 'DELETE',
    entity: 'CashPositionSnapshot',
    entityId: id,
    changes: {
      observedOn: { old: existing.observedOn.toISOString() },
      cashOnHandCents: { old: existing.cashOnHandCents },
    },
  })

  return NextResponse.json({ deleted: id })
}
