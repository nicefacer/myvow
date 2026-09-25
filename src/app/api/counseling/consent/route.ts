import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { openSessionWithConsent } from '@/lib/consent'
import { clinicalGateRefusal } from '@/lib/clinical-gate-response'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'

const bodySchema = z.object({ counselorId: z.string().uuid() })

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    // Wording a member can act on. DisclosureGate renders whatever `error`
    // says, in red, so the literal word "Unauthorized" was what a signed-out
    // member saw for having been signed out.
    //
    // Deliberately still no `code`. gateRedirect's AUTH_REQUIRED case sends
    // the caller to ChatRestore's chat page, which is the wrong place for
    // somebody who was booking a therapist -- see the comment there. Adding
    // the code here is the breaking change, and it waits until the
    // destination is threaded through.
    return NextResponse.json(
      { error: 'Please sign in to continue.' },
      { status: 401 }
    )
  }

  let parsed
  try {
    parsed = bodySchema.safeParse(await req.json())
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  // The subject comes from the session, never the request body: a body value
  // would decide whose acknowledgement is recorded.
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json(
      { error: 'Account is not provisioned for counseling' },
      { status: 409 }
    )
  }

  try {
    const { sessionId } = await openSessionWithConsent({
      subjectId: user.subjectId,
      counselorId: parsed.data.counselorId,
      ipAddress: clientIpFrom(req.headers),
      userAgent: userAgentFrom(req.headers),
    })
    return NextResponse.json({ sessionId }, { status: 201 })
  } catch (err) {
    // The two gate refusals, in the one shape every gated route gives them.
    // Neither is a failure: one is a page the member has to read, the other is
    // paperwork that is not theirs. See clinical-gate-response.ts for why they
    // are told apart and what each one does and does not carry.
    const refusal = clinicalGateRefusal(err, {
      subjectId: user.subjectId,
      route: 'counseling/consent',
    })
    if (refusal) return refusal
    // The message can name an unapproved counselor or an altered disclosure,
    // so it is logged rather than returned.
    console.error('[consent] failed to open session', err)
    return NextResponse.json(
      { error: 'We could not start this engagement. Please try again or contact support.' },
      { status: 500 }
    )
  }
}
