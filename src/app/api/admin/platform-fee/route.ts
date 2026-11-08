import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

const bodySchema = z.object({
  feeBps: z.number().int().min(0).max(5000),
  note: z.string().max(300).optional(),
})

/**
 * The caller, confirmed to be an administrator, or the response to send back.
 *
 * By session id, not email: the email column is identity data, read only
 * through src/lib/identity.ts. The role comes from the database rather than
 * the session token, so an account demoted since its token was issued is
 * refused here while that token is still valid.
 *
 * Both handlers go through this. /api/admin is already gated to admins by
 * middleware, but middleware is one file, one matcher and one framework
 * mechanism (see src/lib/security/admin-guard.ts), and it reads the JWT -- so
 * it is the outer filter, not the decision. GET used to have no check of its
 * own at all, which made it the one endpoint in this namespace where that
 * outer filter was the only thing between a reader and the platform's fee
 * history: every rate this business has ever charged, when it changed, and
 * who changed it.
 */
async function requireAdmin(): Promise<
  { ok: true; user: { id: string; role: string } } | { ok: false; response: NextResponse }
> {
  const session = await getServerSession(authOptions)
  const sessionUserId = (session?.user as { id?: unknown } | undefined)?.id
  if (typeof sessionUserId !== 'string' || !sessionUserId) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const user = await prisma.user.findUnique({
    where: { id: sessionUserId },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { ok: true, user }
}

export async function GET() {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.response

  const history = await prisma.platformFeeSetting.findMany({
    orderBy: { effectiveFrom: 'desc' },
    take: 20,
  })
  return NextResponse.json({ current: history.find((h) => h.retiredAt === null), history })
}

/**
 * Changes the platform rate by inserting a new version and retiring the old
 * one. Never an update: "what was our rate in March, and who changed it" has
 * to have an answer, and rates already frozen onto escrow rows are untouched.
 *
 * Capped at 5000 bps. A platform fee above 50% is far more likely to be a
 * typo than an intention.
 */
export async function POST(req: Request) {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.response
  const { user } = gate

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid rate' }, { status: 400 })

  const created = await prisma.$transaction(async (tx) => {
    // Serialise changes: without this, two admins saving at once would each
    // retire the old row and each insert a new one, leaving two rates live.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'platform-fee-setting'}))`
    await tx.platformFeeSetting.updateMany({
      where: { retiredAt: null },
      data: { retiredAt: new Date() },
    })
    return tx.platformFeeSetting.create({
      data: {
        feeBps: parsed.data.feeBps,
        effectiveFrom: new Date(),
        changedByUserId: user.id,
        note: parsed.data.note ?? null,
      },
    })
  })

  return NextResponse.json(created, { status: 201 })
}
