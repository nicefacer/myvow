import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { deleteAccount } from '@/lib/account-deletion'
import { logAudit } from '@/lib/audit'
import { rateLimit } from '@/lib/rate-limit'

/**
 * Canonical "delete my account" endpoint, used by every settings page.
 *
 * Requires an explicit `{ confirm: "DELETE" }` body so a stray fetch can never
 * wipe an account.
 */
export async function DELETE(req: NextRequest) {
  const ip = rateLimitIp(req.headers)
  const { success } = rateLimit({ key: `account-delete:${ip}`, limit: 5, windowMs: 300_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json().catch(() => ({}))
    if (body?.confirm !== 'DELETE') {
      return NextResponse.json(
        { error: 'Type DELETE to confirm.', hint: 'Body must include { "confirm": "DELETE" }' },
        { status: 400 }
      )
    }

    const userId = (session.user as any).id as string
    const email = session.user.email ?? undefined

    const result = await deleteAccount(userId)

    await logAudit({
      userId,
      userEmail: email,
      action: 'DELETE',
      entity: 'User',
      entityId: userId,
      ipAddress: ip,
    })

    return NextResponse.json({
      ok: true,
      mode: result.mode,
      message: 'Your account data has been removed and your record anonymised.',
    })
  } catch (err) {
    console.error('[account delete]', err)
    return NextResponse.json({ error: 'We could not delete the account.' }, { status: 500 })
  }
}
