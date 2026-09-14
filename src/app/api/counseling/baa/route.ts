import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { signBaa } from '@/lib/baa'
import { rateLimit } from '@/lib/rate-limit'

/**
 * The signer's own details, and nothing about who they are signing for.
 *
 * `agreed: z.literal(true)` is not decoration: it makes an unchecked box a 400
 * rather than a recorded signature.
 *
 * There is deliberately no counselorId and no churchId here. A counterparty in
 * the body would let one counselor bind another to a HIPAA obligation, and the
 * row would name the wrong business associate for the six years it is
 * retained. The signing party comes from the session, full stop.
 */
const BaaBody = z.object({
  signerName: z.string().trim().min(2).max(150),
  signerTitle: z.string().trim().min(2).max(150),
  signerEmail: z.string().trim().email().max(200),
  agreed: z.literal(true),
})

/**
 * Records a counselor's click-through signature on the Business Associate
 * Agreement.
 *
 * Shaped after /api/chatrestore/consent: the same session lookup, the same
 * `{ code, error }` refusal, the same ip and user-agent extraction.
 *
 * The refusals from signBaa are told apart by `name` rather than by a regex on
 * the message -- that is why baa.ts types them -- and `name` survives a
 * bundler boundary that could leave this module and baa.ts holding separate
 * copies of the same class.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) {
    return NextResponse.json(
      { code: 'AUTH_REQUIRED', error: 'Please sign in first.' },
      { status: 401 }
    )
  }

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  const counselor = user
    ? await prisma.counselor.findUnique({
        where: { userId: user.id },
        select: { id: true, isApproved: true, providerType: true },
      })
    : null
  // One refusal for "not a counselor" and "not yet approved": both mean this
  // account cannot bind itself as a business associate today, and separating
  // them would tell a caller which counselor accounts exist.
  if (!counselor || !counselor.isApproved) {
    return NextResponse.json(
      {
        code: 'NOT_A_COUNSELOR',
        error: 'Only an approved counselor can sign the business associate agreement.',
      },
      { status: 403 }
    )
  }

  // A pastoral coach is not a business associate: there is no PHI in that lane
  // to put under an agreement. The page at /counselor/baa already says so and
  // never renders them the form, but the route is what a POST actually meets.
  //
  // Without this they were refused only incidentally, by signBaa failing to
  // find a ClinicalExtension, and told to "complete credentialing" -- advice
  // for a lane they are not in and cannot enter by filling anything in. Same
  // wording as the page, so the two cannot tell one person two stories.
  if (counselor.providerType !== 'CLINICAL_THERAPIST') {
    return NextResponse.json(
      {
        code: 'NOT_A_CLINICAL_PROVIDER',
        error:
          'This agreement is signed by approved clinical providers. If you believe you should be able to sign it, contact privacy@myvow.app.',
      },
      { status: 403 }
    )
  }

  let parsed
  try {
    parsed = BaaBody.safeParse(await req.json())
  } catch {
    return NextResponse.json(
      { code: 'INVALID_BODY', error: 'We could not read that form.' },
      { status: 400 }
    )
  }
  if (!parsed.success) {
    return NextResponse.json(
      {
        code: 'INVALID_BODY',
        error:
          'Please give your full name, your title, a valid email address, and tick the box to agree.',
      },
      { status: 400 }
    )
  }

  const limited = rateLimit({ key: `baa:${counselor.id}`, limit: 5, windowMs: 60_000 })
  if (!limited.success) {
    return NextResponse.json(
      { code: 'RATE_LIMITED', error: 'Too many attempts. Give it a moment.' },
      { status: 429 }
    )
  }

  try {
    // Only the validated fields are forwarded, never the parsed body spread
    // wholesale: an unrecognised key in the request must not reach signBaa,
    // where a churchId would become a second counterparty.
    const signed = await signBaa({
      counselorId: counselor.id,
      signerName: parsed.data.signerName,
      signerTitle: parsed.data.signerTitle,
      signerEmail: parsed.data.signerEmail,
      // Trimmed to what the columns can hold, in the same shape
      // /api/counseling/consent uses. x-forwarded-for is a list -- two IPv6
      // hops is 79 characters against a VarChar(45) -- and a user agent has no
      // length limit at all. Untrimmed, Postgres raises 22001 and Prisma
      // raises P2000, which the duplicate check below does not match, so the
      // counselor gets a 500 and can never sign. Every clinical match with
      // them is then refused BAA_REQUIRED forever, and the member is told
      // their therapist is unavailable rather than anyone being told a column
      // overflowed.
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: req.headers.get('user-agent')?.slice(0, 300) ?? null,
    })
    return NextResponse.json({ signedAt: signed.signedAt })
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    const code = (err as { code?: string } | null)?.code
    const duplicate =
      code === 'P2002' || (err instanceof Error && err.message.includes('Unique constraint'))

    // Already signed is not a failure. The partial unique index is per
    // (counterparty, document), so this is a double-submit against the
    // agreement in force, and the signature they meant to leave is on file.
    if (duplicate) {
      return NextResponse.json(
        {
          code: 'ALREADY_SIGNED',
          error: 'You have already signed the agreement currently in force.',
        },
        { status: 409 }
      )
    }

    // Credentialing is a step the counselor can finish -- a licence, an NPI,
    // malpractice cover -- not a failure, and it must not be rendered as one.
    if (name === 'ClinicalCredentialsRequiredError') {
      return NextResponse.json(
        {
          code: 'CREDENTIALS_REQUIRED',
          error:
            'Your clinical credentials are not on file yet. Complete credentialing and this agreement will be ready to sign.',
        },
        { status: 409 }
      )
    }

    // A malformed call is a bug here, not anything the signer can act on, but
    // it is still their form that failed.
    if (name === 'BaaInputError') {
      return NextResponse.json(
        { code: 'INVALID_BODY', error: 'We could not record that signature. Please try again.' },
        { status: 400 }
      )
    }

    // An altered agreement, or anything unexpected. The message can carry a
    // document id and a pair of hashes, so it is logged rather than returned,
    // and nobody is told they signed something that was not recorded.
    console.error('[baa] failed to record signature', err)
    return NextResponse.json(
      {
        code: 'AGREEMENT_UNAVAILABLE',
        error: 'We could not record that signature. Please try again or contact support.',
      },
      { status: 500 }
    )
  }
}
