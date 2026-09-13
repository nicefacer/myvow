import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { NppRequiredError, openSessionWithConsent } from '@/lib/consent'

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
      return NextResponse.json(
        {
          code: 'NPP_REQUIRED',
          error:
            'Before your first session with a licensed therapist, please read how your health information is handled.',
        },
        { status: 403 }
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
