import { NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import {
  grantIsUsable,
  grantCoversScope,
  issueRoadmapCookie,
  SCOPE_COOKIES,
  type AccessScope,
} from '@/lib/access-grants'

const SCOPES: AccessScope[] = ['ROADMAP', 'MILESTONES']

/**
 * One unlock endpoint for every gated page.
 *
 * The scope comes from the request, but it is only ever used to *narrow*
 * access: a grant that does not carry the scope is rejected exactly like a
 * wrong password, so asking for a scope you were not given gains nothing.
 */
export async function POST(req: Request) {
  const ip = rateLimitIp(req.headers)
  const limited = rateLimit({ key: `access:${ip}`, limit: 5, windowMs: 15 * 60_000 })
  if (!limited.success)
    return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 })

  const body = await req.json().catch(() => ({}))
  const password = typeof body.password === 'string' ? body.password : ''
  const scope = body.scope as AccessScope
  if (!password) return NextResponse.json({ error: 'Password required.' }, { status: 400 })
  if (!SCOPES.includes(scope))
    return NextResponse.json({ error: 'Unknown page.' }, { status: 400 })

  // No identifier is submitted, so every unrevoked grant is a candidate. The
  // list is one row per invited viewer, and the rate limiter above is what
  // stops the loop being used as an oracle.
  const candidates = await prisma.contentAccessGrant.findMany({ where: { revokedAt: null } })

  for (const grant of candidates) {
    if (!grantIsUsable(grant)) continue
    if (!grantCoversScope(grant, scope)) continue
    if (!(await bcrypt.compare(password, grant.passwordHash))) continue

    await prisma.contentAccessGrant.update({
      where: { id: grant.id },
      data: { lastViewedAt: new Date(), viewCount: { increment: 1 } },
    })

    const cookie = SCOPE_COOKIES[scope]
    const res = NextResponse.json({ ok: true })
    res.cookies.set(cookie.name, issueRoadmapCookie(grant.id), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: cookie.path,
      maxAge: 12 * 60 * 60,
    })
    return res
  }

  // One message for wrong, revoked, expired and out-of-scope alike, so a
  // stranger cannot confirm that a grant exists or what it opens.
  return NextResponse.json({ error: 'That password is not valid.' }, { status: 401 })
}
