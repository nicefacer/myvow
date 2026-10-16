/**
 * POST /api/auth/device/check -- does this browser's cookie satisfy the login
 * factor for the signed-in member?
 *
 * POST ONLY, and that is load-bearing. The device cookie is SameSite=Lax, and
 * Lax cookies ARE sent on top-level cross-site GET navigation. A GET handler
 * that granted trust would let another site navigate the member's browser here
 * and cause the trust to be granted and the cookie rotated. It is also a POST
 * because it mutates: on a match it stamps loginVerifiedAt and rotates the
 * cookie token. GET /api/auth/me stays the read-only summary it is. Do not add
 * a GET export to this file.
 *
 * Call it at most once per login attempt. The rotation is a conditional claim:
 * if two checks race, one wins and the loser falls back to requesting a code.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import {
  TRUSTED_DEVICE_COOKIE,
  checkTrustedDevice,
  cookieOptions,
  trustWindowMs,
} from '@/lib/trusted-device'

export const dynamic = 'force-dynamic'

export async function POST() {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const token = (await cookies()).get(TRUSTED_DEVICE_COOKIE)?.value ?? null
  const { trusted, rotated } = await checkTrustedDevice(userId, token)

  const res = NextResponse.json({ trusted })
  if (trusted && rotated) {
    res.cookies.set(TRUSTED_DEVICE_COOKIE, rotated, cookieOptions(trustWindowMs()))
  }
  return res
}
