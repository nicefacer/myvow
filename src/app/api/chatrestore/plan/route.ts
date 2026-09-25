import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { generatePlanForCase, getActivePlanForCase } from '@/lib/covenant-plan'
import { openCaseProfile } from '@/lib/case-profile'
import { refuseIfCounselingClosed } from '@/lib/closed-conversation'

/**
 * The signed-in member, from the session and nowhere else.
 *
 * This used to fall back to the literal id 'user123' when there was no
 * session, so anyone on the internet could read and generate restoration
 * plans; nothing in the request body is consulted either. Looked up by email,
 * as request-review does, so a session whose user has since been deleted is
 * refused rather than acting on a dangling id.
 */
async function sessionUser(): Promise<{ id: string; subjectId: string | null } | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  return prisma.user.findUnique({ where: { email }, select: { id: true, subjectId: true } })
}

const UNAUTHORIZED = { error: 'Please sign in first.' }

/**
 * A restoration plan is built from the member's case -- her pathway, her
 * boundaries, her reflections -- so while her counseling is closed it is
 * withheld exactly as the conversations are (src/lib/closed-conversation.ts).
 */
async function closedRefusal(user: { id: string; subjectId: string | null }, route: string) {
  const refusal = await refuseIfCounselingClosed(user, route)
  return refusal ? NextResponse.json(refusal.body, { status: refusal.status }) : null
}

// Asking for a restoration plan is an explicit, deliberate act by the person
// the record is about, so it is a legitimate point to open a case profile —
// but it goes through openCaseProfile, which records consent and stamps the
// proxy token, rather than creating a bare row.
async function ensureCaseProfile(userId: string) {
  return openCaseProfile(userId)
}

async function isPaidTier(userId: string): Promise<boolean> {
  // covenant_subscriptions is a Phase-1 RLS table (Slice 7); this is the
  // caller checking their own tier.
  const sub = await withRls(userId, 'MEMBER', (tx) =>
    tx.covenantSubscription.findUnique({ where: { userId } })
  )
  if (!sub) return false
  return sub.tier === 'STANDER' || sub.tier === 'MIRACLE'
}

// GET  /api/chatrestore/plan     — return active plan (or null)
export async function GET() {
  try {
    const user = await sessionUser()
    if (!user) return NextResponse.json(UNAUTHORIZED, { status: 401 })
    const refused = await closedRefusal(user, 'GET /api/chatrestore/plan')
    if (refused) return refused
    const userId = user.id

    const profile = await ensureCaseProfile(userId)
    const plan = await getActivePlanForCase(profile.id)
    const paid = await isPaidTier(userId)
    return NextResponse.json({
      plan,
      tier: paid ? 'PAID' : 'FREE',
      profile: {
        activePathway: profile.activePathway,
        pathwayDay: profile.pathwayDay,
      },
    })
  } catch (err) {
    console.error('[plan GET]', err)
    return NextResponse.json({ error: 'internal_error' }, { status: 500 })
  }
}

// POST /api/chatrestore/plan     — generate (or regenerate) a plan
// body: { force?: boolean }      — force=true archives existing and creates a fresh one
export async function POST(req: NextRequest) {
  try {
    const user = await sessionUser()
    if (!user) return NextResponse.json(UNAUTHORIZED, { status: 401 })
    const refused = await closedRefusal(user, 'POST /api/chatrestore/plan')
    if (refused) return refused
    const userId = user.id

    // Only `force` is read. Any userId a caller puts here is ignored.
    const body = await req.json().catch(() => ({}))
    const force = Boolean(body?.force)

    if (!(await isPaidTier(userId))) {
      return NextResponse.json(
        { error: 'upgrade_required', message: 'The 7-Day Restoration Plan is a Covenant Stander feature.' },
        { status: 402 }
      )
    }

    const profile = await ensureCaseProfile(userId)
    const result = await generatePlanForCase(profile.id, { force })
    const plan = await getActivePlanForCase(profile.id)
    return NextResponse.json({ ...result, plan })
  } catch (err) {
    console.error('[plan POST]', err)
    return NextResponse.json({ error: 'internal_error' }, { status: 500 })
  }
}
