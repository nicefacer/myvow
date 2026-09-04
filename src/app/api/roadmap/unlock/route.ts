import { NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { grantIsUsable, issueRoadmapCookie, ROADMAP_COOKIE } from '@/lib/roadmap-access'

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for') ?? 'unknown'
  const limited = rateLimit({ key: `roadmap:${ip}`, limit: 5, windowMs: 15 * 60_000 })
  if (!limited.success)
    return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 })

  const body = await req.json().catch(() => ({}))
  const password = typeof body.password === 'string' ? body.password : ''
  if (!password) return NextResponse.json({ error: 'Password required.' }, { status: 400 })

  // No identifier is submitted, so every unrevoked grant is a candidate. The
  // list is one row per invited viewer, and the rate limiter above is what
  // stops the loop being used as an oracle.
  const candidates = await prisma.roadmapAccessGrant.findMany({ where: { revokedAt: null } })

  for (const grant of candidates) {
    if (!grantIsUsable(grant)) continue
    if (!(await bcrypt.compare(password, grant.passwordHash))) continue

    await prisma.roadmapAccessGrant.update({
      where: { id: grant.id },
      data: { lastViewedAt: new Date(), viewCount: { increment: 1 } },
    })

    const res = NextResponse.json({ ok: true })
    res.cookies.set(ROADMAP_COOKIE, issueRoadmapCookie(grant.id), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/roadmap',
      maxAge: 12 * 60 * 60,
    })
    return res
  }

  // One message for every failure. Distinguishing "wrong password" from
  // "revoked" or "expired" would confirm to a stranger that a grant exists.
  return NextResponse.json({ error: 'That password is not valid.' }, { status: 401 })
}
