import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { unlockConversations } from '@/lib/panic'
import { requiresReentry, REENTRY_WINDOW_MS } from '@/lib/reentry'

/**
 * Reopens the chat after a safety lock or a panic.
 *
 * Deliberately does NOT verify a passkey itself. The client completes the
 * existing step-up ceremony first, which stamps `passkeyVerifiedAt`; this only
 * checks that the stamp is fresh. One WebAuthn implementation is enough, and a
 * second one written for this path is a second one to get wrong.
 */
export async function POST() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, passkeyVerifiedAt: true },
  })
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

  // Re-checked server-side. A client that skipped the ceremony and called this
  // directly is exactly the case the lock exists for.
  const stale = requiresReentry(
    { status: 'LOCKED_BY_SAFETY' },
    user.passkeyVerifiedAt?.getTime() ?? null
  )
  if (stale) {
    return NextResponse.json(
      {
        error: 'Please confirm with your passkey to continue.',
        code: 'PASSKEY_REQUIRED',
        windowMs: REENTRY_WINDOW_MS,
      },
      { status: 403 }
    )
  }

  const reopened = await unlockConversations(user.id)
  return NextResponse.json({ ok: true, reopened })
}
