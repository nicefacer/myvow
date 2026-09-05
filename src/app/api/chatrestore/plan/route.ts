import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { generatePlanForCase, getActivePlanForCase } from '@/lib/covenant-plan'
import { openCaseProfile } from '@/lib/case-profile'

// Match the convention used by /api/chatrestore/profile — dev fallback so the UI is developable
// without production auth wired.
async function resolveUserId(): Promise<string> {
  const session = await getServerSession(authOptions)
  if (session?.user) return (session.user as any).id
  return 'user123'
}

// Asking for a restoration plan is an explicit, deliberate act by the person
// the record is about, so it is a legitimate point to open a case profile —
// but it goes through openCaseProfile, which records consent and stamps the
// proxy token, rather than creating a bare row.
async function ensureCaseProfile(userId: string) {
  return openCaseProfile(userId)
}

async function isPaidTier(userId: string): Promise<boolean> {
  const sub = await prisma.covenantSubscription.findUnique({ where: { userId } })
  if (!sub) return false
  return sub.tier === 'STANDER' || sub.tier === 'MIRACLE'
}

// GET  /api/chatrestore/plan     — return active plan (or null)
export async function GET() {
  try {
    const userId = await resolveUserId()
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
    const userId = await resolveUserId()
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
