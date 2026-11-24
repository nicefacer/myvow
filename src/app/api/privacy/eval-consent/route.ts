/**
 * A member turning their own question-keeping on or off.
 *
 * Acts only on the signed-in member's own subject token. There is deliberately
 * no way to name a subject in the body: a route that accepted one would let any
 * signed-in account consent on somebody else's behalf, and consent given by
 * another party is not consent.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { grantEvalConsent, withdrawEvalConsent } from '@/lib/knowledge/eval-consent'

export async function POST(req: NextRequest) {
  const session = (await getServerSession(authOptions)) as { user?: { id?: string } } | null
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // The subject token is read from the database against the session's user id,
  // never taken from the request. See User.subjectId: it is never exposed to a
  // client, so a client could not supply the right one anyway -- and must not
  // be able to supply a wrong one.
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { subjectId: true, status: true },
  })
  if (!user || user.status !== 'ACTIVE') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 })
  }

  const action = (body as { action?: unknown })?.action

  if (action === 'withdraw') {
    const { questionsDeleted } = await withdrawEvalConsent(user.subjectId)
    return NextResponse.json({ ok: true, questionsDeleted })
  }

  if (action !== 'grant') {
    return NextResponse.json({ error: "action must be 'grant' or 'withdraw'." }, { status: 400 })
  }

  const { termsText, termsSha256, acknowledged } = body as {
    termsText?: unknown
    termsSha256?: unknown
    acknowledged?: unknown
  }
  if (typeof termsText !== 'string' || typeof termsSha256 !== 'string') {
    return NextResponse.json(
      { error: 'Send back the terms that were displayed, and their hash.' },
      { status: 400 }
    )
  }

  const verdict = await grantEvalConsent({
    subjectId: user.subjectId,
    termsText,
    termsSha256,
    acknowledged: acknowledged === true,
  })
  if (verdict.status === 'REJECTED') {
    return NextResponse.json({ error: verdict.reason }, { status: 400 })
  }
  return NextResponse.json({ ok: true })
}
