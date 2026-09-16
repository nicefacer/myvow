import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sessionCoachUser } from '@/lib/coach-profile'

const bodySchema = z.object({
  email: z.string().trim().email().max(200),
})

/**
 * Spouse invitation.
 *
 * This used to take no session -- it acted as the literal id 'dummy-user-id'
 * -- and email any address it was given, from our domain, with a link built
 * on the fixed token `temp_token_123`. That made it an open relay for
 * invitation mail, and every invitation it sent pointed at a token nothing
 * ever issued or could accept.
 *
 * The caller is now the session's coach profile. Nothing is sent, because
 * there is still no invitation record to put behind a link: an email whose
 * button leads nowhere is worse than none, and in this product an unexpected
 * "your spouse invited you" message can land in front of exactly the person
 * the member is careful around. 501 says plainly that the feature is not
 * available, and the page shows that instead of a false "Invitation Sent".
 */
export async function POST(req: Request) {
  const coachUser = await sessionCoachUser()
  if (!coachUser) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 })
  }

  return NextResponse.json(
    { error: 'Spouse invitations are not available yet. No email was sent.' },
    { status: 501 }
  )
}
