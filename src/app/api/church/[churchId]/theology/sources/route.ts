/**
 * A church's own corpus contributions.
 *
 * Lists what this church has put into the comparison corpus, publishes one of
 * its sermons into it, or registers an institutional work it holds the rights
 * to. Authorised exactly as the sermon routes are: not merely signed in, and
 * not merely an administrator of SOME church. A church admin has no business
 * publishing another congregation's material.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import {
  SourceRejectedError,
  ensureChurchOrganisation,
  publishSermon,
  registerSource,
} from '@/lib/theology/sources'
import type { VisibilityBand } from '@/lib/theology/visibility'

export const dynamic = 'force-dynamic'

const PUBLISHABLE_BANDS: readonly VisibilityBand[] = ['TENANT', 'SHARED_RESEARCH', 'PUBLIC']

const REGISTERABLE_KINDS = [
  'LECTURE',
  'DEBATE',
  'CLASS',
  'BOOK',
  'ARTICLE',
  'COMMENTARY',
  'PERIODICAL',
  'POSITION_PAPER',
] as const
type RegisterableKind = (typeof REGISTERABLE_KINDS)[number]

/** Confirms the caller administers THIS church. */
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

export async function GET(_req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  const sources = await prisma.theologicalSource.findMany({
    where: { churchId },
    orderBy: { updatedAt: 'desc' },
    take: 200,
    select: {
      id: true,
      kind: true,
      status: true,
      visibility: true,
      title: true,
      author: true,
      publishedOn: true,
      sermonId: true,
      rightsAttestedAt: true,
      withdrawnAt: true,
      withdrawnReason: true,
      updatedAt: true,
      organisation: { select: { id: true, name: true } },
      tradition: { select: { id: true, name: true } },
      _count: { select: { passages: true, holders: true } },
    },
  })

  return NextResponse.json({ sources })
}

export async function POST(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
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
  if (!PUBLISHABLE_BANDS.includes(visibility)) {
    return NextResponse.json(
      { error: `visibility must be one of ${PUBLISHABLE_BANDS.join(', ')}.` },
      { status: 400 }
    )
  }

  // The rights confirmation is a named administrator's act, so the attesting
  // user is the signed-in caller and never a value from the body. A route that
  // accepted an attester id from a request would be recording an attestation
  // the named person may never have made.
  const acknowledged = payload.rightsAcknowledged === true
  const attester = acknowledged ? auth.userId : null

  const traditionId =
    typeof payload.traditionId === 'string' && payload.traditionId ? payload.traditionId : null

  try {
    if (typeof payload.sermonId === 'string' && payload.sermonId) {
      const { sourceId } = await publishSermon({
        churchId,
        sermonId: payload.sermonId,
        visibility,
        rightsAttestedByUserId: attester,
        traditionId,
        authorRole: typeof payload.authorRole === 'string' ? payload.authorRole : null,
        licenseNote: typeof payload.licenseNote === 'string' ? payload.licenseNote : null,
        sourceUrl: typeof payload.sourceUrl === 'string' ? payload.sourceUrl : null,
      })
      return NextResponse.json({ sourceId }, { status: 201 })
    }

    const kind = String(payload.kind ?? '') as RegisterableKind
    if (!REGISTERABLE_KINDS.includes(kind)) {
      return NextResponse.json(
        { error: `kind must be one of ${REGISTERABLE_KINDS.join(', ')}, or pass a sermonId.` },
        { status: 400 }
      )
    }

    const publishedOnRaw = typeof payload.publishedOn === 'string' ? payload.publishedOn.trim() : ''
    const publishedOn = publishedOnRaw ? new Date(publishedOnRaw) : null
    if (publishedOn && Number.isNaN(publishedOn.getTime())) {
      return NextResponse.json({ error: 'publishedOn is not a valid date.' }, { status: 400 })
    }

    // A church registering an institutional work files it under its own
    // organisation unless it names another it is allowed to use; registerSource
    // refuses one belonging to a different congregation.
    const organisationId =
      typeof payload.organisationId === 'string' && payload.organisationId
        ? payload.organisationId
        : (await ensureChurchOrganisation({ churchId, traditionId })).id

    const { sourceId } = await registerSource({
      organisationId,
      churchId,
      traditionId,
      kind,
      title: String(payload.title ?? ''),
      author: String(payload.author ?? ''),
      authorRole: typeof payload.authorRole === 'string' ? payload.authorRole : null,
      publishedOn,
      sourceUrl: typeof payload.sourceUrl === 'string' ? payload.sourceUrl : null,
      licenseNote: typeof payload.licenseNote === 'string' ? payload.licenseNote : null,
      visibility,
      rightsAttestedByUserId: attester,
    })
    return NextResponse.json({ sourceId, status: 'DRAFT' }, { status: 201 })
  } catch (err) {
    if (err instanceof SourceRejectedError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[theology] source write failed', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'That could not be saved. Please try again.' }, { status: 500 })
  }
}
