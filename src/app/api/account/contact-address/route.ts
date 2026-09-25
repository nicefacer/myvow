import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import {
  parseContactAddress,
  parsePhone,
  hasAnyAddressField,
  type ContactAddress,
} from '@/lib/contact-address'
import { getIdentity, setContactDetails } from '@/lib/identity'

/**
 * Save the signed-in member's contact address.
 *
 * The address is validated here (all six fields, no PO box) and sealed into
 * users_phi -- it never touches a plaintext column. Members are required to
 * provide one; the gate in middleware sends anyone without it here, via their
 * profile page.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // The member reading their own details back to edit them -- a self-read, so
  // through getIdentity, not a reveal.
  const identity = await getIdentity(userId)
  return NextResponse.json({
    address: identity?.address ?? null,
    phone: identity?.phone ?? null,
  })
}

export async function POST(req: NextRequest | Request) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const limited = rateLimit({ key: `contact-address:${userId}`, limit: 10, windowMs: 60_000 })
  if (!limited.success) {
    return NextResponse.json({ error: 'Too many attempts. Try again shortly.' }, { status: 429 })
  }

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 })
  }

  // Both fields are optional here -- Settings is a self-service editor and a free
  // member may set one, both, or neither. `undefined` leaves the stored value
  // untouched; the compulsion for paid/role users is enforced at those actions,
  // not on this route. An address is only validated when at least one field is
  // filled, so a phone-only save does not trip the "address required" rule.
  try {
    const address: ContactAddress | undefined = hasAnyAddressField(body)
      ? parseContactAddress(body)
      : undefined

    let phone: string | null | undefined
    if ('phone' in (body as Record<string, unknown>)) {
      const raw = (body as Record<string, unknown>).phone
      phone = raw === null || (typeof raw === 'string' && raw.trim() === '') ? null : parsePhone(raw)
    }

    if (address === undefined && phone === undefined) {
      return NextResponse.json({ error: 'Enter an address or phone number to save.' }, { status: 400 })
    }

    const saved = await setContactDetails(userId, { address, phone })
    if (!saved) {
      // No sealed identity to attach the details to -- an account in a state the
      // member cannot fix by resubmitting.
      return NextResponse.json({ error: 'Could not save your details' }, { status: 409 })
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    // parseContactAddress / parsePhone throw ContactAddressError, branched on by
    // name so a bundler boundary cannot turn a 400 into a 500.
    if ((error as Error)?.name === 'ContactAddressError') {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 })
    }
    throw error
  }
}
