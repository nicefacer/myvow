import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { deleteAccount } from '@/lib/account-deletion'
import { logAudit } from '@/lib/audit'
import { clientIpFrom } from '@/lib/client-headers'

/**
 * Legacy ChatRestore account-deletion endpoint.
 *
 * Kept so older clients keep working; the behaviour now comes from the single
 * shared implementation in lib/account-deletion.
 */
export async function DELETE(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

    const body = await req.json().catch(() => ({}))
    if (body?.confirm !== 'DELETE') {
      return NextResponse.json(
        { error: 'confirmation_required', hint: 'Body must include { "confirm": "DELETE" }' },
        { status: 400 }
      )
    }

    const userId = (session.user as any).id as string
    const result = await deleteAccount(userId)

    await logAudit({
      userId,
      userEmail: session.user.email ?? undefined,
      action: 'DELETE',
      entity: 'User',
      entityId: userId,
      ipAddress: clientIpFrom(req.headers) ?? undefined,
    })

    return NextResponse.json({
      ok: true,
      mode: result.mode,
      message: 'Account data removed; user record anonymized.',
    })
  } catch (err) {
    console.error('[account DELETE]', err)
    return NextResponse.json({ error: 'internal_error' }, { status: 500 })
  }
}
