import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import {
  inviteProspect,
  programmeReport,
  setProspectStage,
  upsertProspect,
} from '@/lib/knowledge/prospects'
import { denominationBySlug } from '@/lib/knowledge/tenancy'
import { CONTRIBUTOR_KINDS } from '@/lib/knowledge/contributor-schema'
import { requireStaff, notFound, serverError } from '@/lib/knowledge/http'

/**
 * The acquisition programme: the sources we intend to reach.
 *
 * Staff only, all of it. These rows hold notes written ABOUT an institution,
 * not for it, and nothing here is ever shown in the contributor portal.
 *
 * GET returns the list and the programme report. The report's one honest
 * number is resourcesContributed: a hundred prospects at CONTACTED is a
 * hundred emails sent, which is not a corpus.
 *
 * POST adds or updates a source, moves one along, or mints a registration
 * link. ONBOARDED is not settable: it is set when a contributor actually
 * registers through an invitation, so the programme cannot report an arrival
 * that did not happen.
 */
const bodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('upsert'),
    denominationSlug: z.string().trim().min(1).max(80),
    kind: z.enum(CONTRIBUTOR_KINDS),
    name: z.string().trim().min(1).max(200),
    website: z.string().trim().max(300).optional(),
    region: z.string().trim().max(120).optional(),
    contactName: z.string().trim().max(200).optional(),
    contactEmail: z.string().trim().max(254).optional(),
    contactRole: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(4000).optional(),
  }),
  z.object({
    action: z.literal('stage'),
    prospectId: z.string().uuid(),
    stage: z.enum(['IDENTIFIED', 'CONTACTED', 'IN_CONVERSATION', 'INVITED', 'DECLINED', 'UNREACHABLE']),
    note: z.string().trim().max(4000).optional(),
  }),
  z.object({ action: z.literal('invite'), prospectId: z.string().uuid() }),
])

export async function GET(req: Request) {
  const auth = await requireStaff()
  if ('error' in auth) return auth.error

  const slug = new URL(req.url).searchParams.get('denomination') ?? ''
  try {
    const denomination = await denominationBySlug(slug)
    if (!denomination) return notFound()

    const [prospects, report] = await Promise.all([
      prisma.acquisitionProspect.findMany({
        where: { denominationId: denomination.id },
        orderBy: [{ stage: 'asc' }, { name: 'asc' }],
        take: 500,
        select: {
          id: true,
          kind: true,
          name: true,
          website: true,
          region: true,
          contactName: true,
          contactEmail: true,
          contactRole: true,
          stage: true,
          notes: true,
          lastContactedAt: true,
          invitedAt: true,
          inviteExpiresAt: true,
          contributorId: true,
        },
      }),
      programmeReport(denomination.id),
    ])

    return NextResponse.json({ denomination, prospects, report })
  } catch (err) {
    return serverError('prospect list', err)
  }
}

export async function POST(req: Request) {
  const auth = await requireStaff()
  if ('error' in auth) return auth.error

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: 'The request could not be read.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please check the highlighted fields.' }, { status: 400 })
  }

  try {
    if (parsed.data.action === 'upsert') {
      const denomination = await denominationBySlug(parsed.data.denominationSlug)
      if (!denomination) return notFound()
      const result = await upsertProspect({
        denominationId: denomination.id,
        kind: parsed.data.kind,
        name: parsed.data.name,
        website: parsed.data.website ?? null,
        region: parsed.data.region ?? null,
        contactName: parsed.data.contactName ?? null,
        contactEmail: parsed.data.contactEmail ?? null,
        contactRole: parsed.data.contactRole ?? null,
        notes: parsed.data.notes ?? null,
        ownerUserId: auth.staffUserId,
      })
      return NextResponse.json(result, { status: result.created ? 201 : 200 })
    }

    if (parsed.data.action === 'stage') {
      const ok = await setProspectStage({
        prospectId: parsed.data.prospectId,
        stage: parsed.data.stage,
        note: parsed.data.note,
      })
      return ok ? NextResponse.json({ stage: parsed.data.stage }) : notFound()
    }

    const prospect = await prisma.acquisitionProspect.findUnique({
      where: { id: parsed.data.prospectId },
      select: { denomination: { select: { slug: true } } },
    })
    if (!prospect) return notFound()

    const invitation = await inviteProspect({
      prospectId: parsed.data.prospectId,
      denominationSlug: prospect.denomination.slug,
    })
    if (!invitation) {
      return NextResponse.json(
        { error: 'That source has already registered, so a new invitation would offer a second archive.' },
        { status: 409 }
      )
    }
    return NextResponse.json(invitation, { status: 201 })
  } catch (err) {
    return serverError('prospect action', err)
  }
}
