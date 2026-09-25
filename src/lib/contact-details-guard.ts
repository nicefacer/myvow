import { NextResponse } from 'next/server'
import { hasContactDetails } from '@/lib/identity'

/**
 * Precondition for the paid/role actions: the user must have a contact address
 * AND a phone number on file.
 *
 * Contact details are never gated at login -- everyone reaches their dashboard
 * first and adds them in Settings when they choose. But paid clients,
 * ambassadors, coaches and staff must be reachable, so the actions that make a
 * user one of those (checkout, an ambassador or coach application, staff
 * onboarding) call this and refuse to proceed until the details are present.
 *
 * Returns a 428 (Precondition Required) response when they are missing, or null
 * when the caller may proceed. The body carries a machine-readable `code` and an
 * optional `redirect` the client can send the user to.
 */
const DEFAULT_MESSAGE =
  'Add your contact address and phone number in Settings before continuing.'

export async function requireContactDetails(
  userId: string,
  opts?: { redirect?: string; message?: string }
): Promise<NextResponse | null> {
  if (await hasContactDetails(userId)) return null
  return NextResponse.json(
    {
      error: opts?.message ?? DEFAULT_MESSAGE,
      code: 'CONTACT_DETAILS_REQUIRED',
      ...(opts?.redirect ? { redirect: opts.redirect } : {}),
    },
    { status: 428 }
  )
}
