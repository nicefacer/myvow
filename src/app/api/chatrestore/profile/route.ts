import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { refuseIfCounselingClosed } from '@/lib/closed-conversation'


/**
 * The member's pathway and day, for the chat header.
 *
 * The subject comes from the session and nowhere else. This used to fall back
 * to the literal id 'user123' when there was no session, answering an
 * unauthenticated caller as that id. Looked up by email, as request-review
 * does. A pathway name ("First 72 Hours After Discovery", "Rebuilding Trust")
 * says what the member is dealing with, so it is withheld while her counseling is closed, like the
 * conversations themselves (src/lib/closed-conversation.ts).
 */
export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    const email = session?.user?.email
    if (!email) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, subjectId: true },
    })
    if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

    const refusal = await refuseIfCounselingClosed(user, 'GET /api/chatrestore/profile')
    if (refusal) return NextResponse.json(refusal.body, { status: refusal.status })
    const userId = user.id

    // Read-only. This used to create a case profile on a GET, which meant
    // merely loading the page opened a health record on whoever was signed in.
    // A profile is now opened only by an explicit act — see openCaseProfile.
    //
    // covenant_case_profiles is a Phase-1 RLS table (Slice 7); this is the
    // caller reading their own case, so it goes through the restricted app
    // role rather than the elevated one.
    const profile = await withRls(userId, 'MEMBER', (tx) =>
      tx.covenantCaseProfile.findUnique({
        where: { userId }
      })
    )

    return NextResponse.json({
      activePathway: profile?.activePathway || 'General Support',
      pathwayDay: profile?.pathwayDay || 1,
    })
  } catch (error) {
    console.error('Error fetching profile:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
