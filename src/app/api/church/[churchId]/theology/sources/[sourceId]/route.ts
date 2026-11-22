/**
 * Changing or withdrawing one of a church's corpus contributions.
 *
 * PATCH narrows or widens the visibility; DELETE withdraws the source. Both
 * authorise against THIS church, and both go through the library rather than
 * writing the row here, so the rights rule and the tombstone rule have one
 * implementation each.
 *
 * Narrowing takes effect immediately, including for the source's passages: a
 * database trigger follows the source's visibility down, so a church
 * retracting a source does not have to trust a later job to finish.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import { SourceRejectedError, setSourceVisibility, withdrawSource } from '@/lib/theology/sources'
import type { VisibilityBand } from '@/lib/theology/visibility'

export const dynamic = 'force-dynamic'

const SETTABLE_BANDS: readonly VisibilityBand[] = ['PRIVATE', 'TENANT', 'SHARED_RESEARCH', 'PUBLIC']

async function requireChurchAdmin(churchId: string) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { userId: actor.userId }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ churchId: string; sourceId: string }> }
) {
  const { churchId, sourceId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 })
  }
  const payload = (body ?? {}) as Record<string, unknown>

  const visibility = String(payload.visibility ?? '') as VisibilityBand
  if (!SETTABLE_BANDS.includes(visibility)) {
    return NextResponse.json(
      { error: `visibility must be one of ${SETTABLE_BANDS.join(', ')}.` },
      { status: 400 }
    )
  }

  // As on the create path: the attester is the signed-in administrator, never
  // a value from the body.
  const attester = payload.rightsAcknowledged === true ? auth.userId : null

  try {
    await setSourceVisibility({
      sourceId,
      churchId,
      visibility,
      rightsAttestedByUserId: attester,
    })
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof SourceRejectedError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[theology] visibility change failed', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'That could not be saved. Please try again.' }, { status: 500 })
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ churchId: string; sourceId: string }> }
) {
  const { churchId, sourceId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  // A reason is required rather than optional. A tombstone that does not say
  // why is not evidence of anything, and the CHECK constraint refuses one.
  let reason = ''
  try {
    const body = (await req.json()) as Record<string, unknown>
    reason = typeof body?.reason === 'string' ? body.reason : ''
  } catch {
    reason = ''
  }

  try {
    await withdrawSource({ sourceId, churchId, reason })
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof SourceRejectedError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[theology] withdrawal failed', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'That could not be saved. Please try again.' }, { status: 500 })
  }
}
