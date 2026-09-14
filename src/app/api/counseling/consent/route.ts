import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { BaaRequiredError, NppRequiredError, openSessionWithConsent } from '@/lib/consent'
import { recordFirewallEvent } from '@/lib/firewall-events'

const bodySchema = z.object({ counselorId: z.string().uuid() })

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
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
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: req.headers.get('user-agent')?.slice(0, 300) ?? null,
    })
    return NextResponse.json({ sessionId }, { status: 201 })
  } catch (err) {
    // Not a failure: the member has a page to read first. It carries its own
    // code so the client can send them there instead of showing them the
    // generic "something went wrong", which would be both untrue and alarming.
    if (err instanceof NppRequiredError) {
      // Counted for the same reason the BAA refusal below is: a gate that
      // refuses everybody looks exactly like a gate that refuses the right
      // people, one member at a time. @@index([verdictKind, createdAt]) makes
      // "how many of these an hour" a query rather than a log trawl.
      recordFirewallEvent({
        subjectId: user.subjectId,
        verdictKind: 'NPP_REQUIRED',
        ruleId: 'clinical-npp-gate',
        route: 'counseling/consent',
      })
      return NextResponse.json(
        {
          code: 'NPP_REQUIRED',
          error:
            'Before your first session with a licensed therapist, please read how your health information is handled.',
        },
        { status: 403 }
      )
    }
    // Also not a failure, and pointedly not the member's. Its own code because
    // the client must tell it apart from NPP_REQUIRED: that one sends the
    // member to a page to read, and this one must send them nowhere at all.
    // Showing someone a document to sign because their therapist has paperwork
    // outstanding would tell them they are the problem.
    //
    // The counselor's id rides on the error for us -- logged below, so an
    // operator can chase the signature -- and never crosses the wire. Who is
    // out of compliance is neither the member's to know nor anything they can
    // act on.
    if (err instanceof BaaRequiredError) {
      console.error('[consent] refused a clinical match: no live BAA', {
        counselorId: err.counselorId,
      })
      // hasLiveBaa answers false when no agreement is seeded at all, so an
      // environment that never ran `npm run disclosures:seed`, or one where
      // the row was retired, refuses every clinical match -- and the wording
      // is per-therapist, so nobody reports it as systemic. This row is what
      // turns "one therapist has paperwork outstanding" and "the ledger is
      // empty" into two different numbers.
      //
      // Deliberately no counselor id, here or in ruleId. FirewallEvent has no
      // counselor column and is not a clinical table; a member's subjectId
      // beside their therapist's id would re-link the two in exactly the place
      // the pseudonym exists to keep them apart. The id stays in the log line
      // above, where an operator chasing the signature can reach it.
      recordFirewallEvent({
        subjectId: user.subjectId,
        verdictKind: 'BAA_REQUIRED',
        ruleId: 'clinical-baa-gate',
        route: 'counseling/consent',
      })
      return NextResponse.json(
        {
          code: 'BAA_REQUIRED',
          error:
            'This therapist is not able to take new sessions just yet, and it is nothing to do with you. Please choose another therapist, or contact support and we will sort it out.',
        },
        { status: 409 }
      )
    }
    // The message can name an unapproved counselor or an altered disclosure,
    // so it is logged rather than returned.
    console.error('[consent] failed to open session', err)
    return NextResponse.json(
      { error: 'We could not start this engagement. Please try again or contact support.' },
      { status: 500 }
    )
  }
}
