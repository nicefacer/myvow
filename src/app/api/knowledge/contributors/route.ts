import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/lib/rate-limit'
import { clientIpFrom } from '@/lib/client-headers'
import {
  contributorRegistrationSchema,
  CONTRIBUTOR_PRIVACY_NOTICE_VERSION,
} from '@/lib/knowledge/contributor-schema'
import { registerContributor } from '@/lib/knowledge/contributor'
import { intakeFor } from '@/lib/knowledge/tenancy'
import { signedInUserId, serverError, unauthorized } from '@/lib/knowledge/http'

/**
 * POST /api/knowledge/contributors
 *
 * Registers a congregation, school, library, publication, lectureship or
 * individual as a contributor to one denomination's corpus.
 *
 * Requires a signed-in account, unlike the church briefing form, and for a
 * reason rather than for consistency: the person registering becomes the first
 * OWNER of the archive and will put their name to a rights grant. An anonymous
 * registration would create an archive nobody can be shown to control, which
 * is the one thing a rights record cannot survive.
 *
 * Registering contributes nothing. It opens an account that may draft; staff
 * verification is what allows submission. That is said on the form and again
 * in the response, because a contributor who thinks they have handed over
 * their collection and has not is worse off than one who knows the next step.
 */

/** Per-IP: three registrations in an hour is generous for a real person. */
const IP_LIMIT = 3
const IP_WINDOW_MS = 60 * 60 * 1000

export async function POST(request: NextRequest) {
  const userId = await signedInUserId()
  if (!userId) return unauthorized()

  // Keyed on the account as well as the address: the account is the thing
  // being limited, and an address is shared by a whole congregation's office.
  const ip = clientIpFrom(request.headers) ?? 'unknown'
  if (
    !rateLimit({ key: `knowledge-register:${userId}`, limit: IP_LIMIT, windowMs: IP_WINDOW_MS })
      .success ||
    !rateLimit({ key: `knowledge-register-ip:${ip}`, limit: IP_LIMIT * 3, windowMs: IP_WINDOW_MS })
      .success
  ) {
    return NextResponse.json(
      { error: 'Too many registrations have been sent. Please wait a while before trying again.' },
      { status: 429 }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'The request could not be read.' }, { status: 400 })
  }

  const parsed = contributorRegistrationSchema.safeParse(body)
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors
    if (fields.privacyNoticeVersion) {
      // A stale page rendered a different notice than the one we would record.
      return NextResponse.json(
        {
          error: 'This page is out of date. Please reload it and send the form again.',
          expected: CONTRIBUTOR_PRIVACY_NOTICE_VERSION,
        },
        { status: 409 }
      )
    }
    return NextResponse.json(
      { error: 'Please check the highlighted fields.', fields: Object.keys(fields) },
      { status: 400 }
    )
  }

  const intake = await intakeFor(parsed.data.denominationSlug)
  if (!intake.open) {
    return NextResponse.json(
      { error: intake.message },
      { status: intake.reason === 'UNKNOWN_DENOMINATION' ? 404 : 409 }
    )
  }

  try {
    const result = await registerContributor({
      denominationId: intake.denomination.id,
      kind: parsed.data.kind,
      displayName: parsed.data.displayName,
      legalName: parsed.data.legalName ?? null,
      contactEmail: parsed.data.contactEmail,
      website: parsed.data.website ?? null,
      city: parsed.data.city ?? null,
      region: parsed.data.region ?? null,
      country: parsed.data.country ?? null,
      holdingsDescription: parsed.data.holdingsDescription ?? null,
      defaultAttributionText: parsed.data.defaultAttributionText ?? null,
      registeredByUserId: userId,
      inviteToken: parsed.data.inviteToken ?? null,
    })

    if (!result.ok) {
      return NextResponse.json(
        {
          error:
            result.reason === 'ALREADY_REGISTERED'
              ? 'You have already registered this contributor. Open the portal to carry on.'
              : 'A contributor of that name is already registered for this fellowship. If that is you, ask an existing owner to invite you.',
          reason: result.reason,
        },
        { status: 409 }
      )
    }

    return NextResponse.json(
      {
        contributorId: result.contributorId,
        slug: result.slug,
        status: 'PENDING',
        next: 'Your registration is with us. You can prepare material now; it can be submitted once we have verified who you are.',
      },
      { status: 201 }
    )
  } catch (err) {
    return serverError('contributor registration', err)
  }
}
