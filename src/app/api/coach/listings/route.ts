import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notify } from '@/lib/notifications/notify'
import {
  ListingError,
  createEventListing,
  createProgramListing,
  listCoachEvents,
  listCoachPrograms,
  DESCRIPTION_MAX,
  TITLE_MAX,
} from '@/lib/coach/listings'

/**
 * A coach's own program and event listings.
 *
 * Creating one submits it for review in the same transaction. The free-or-paid
 * rule is enforced in lib/coach/listings.ts and applied at approval, not here:
 * nothing is charged at submission, because a listing that is then rejected
 * must not have cost anybody anything.
 */

const Program = z.object({
  kind: z.literal('PROGRAM'),
  title: z.string().trim().min(1).max(TITLE_MAX),
  description: z.string().trim().min(1).max(DESCRIPTION_MAX),
  category: z.string().trim().max(120).nullable().optional(),
  website: z.string().trim().url().max(500).nullable().optional(),
  contactInfo: z.string().trim().max(300).nullable().optional(),
  isFree: z.boolean(),
  // Minor units. Sent as an integer so no float ever touches a price.
  priceCents: z.coerce.number().int().min(0).max(100_000_00).optional(),
  currency: z.string().trim().length(3).optional(),
})

const Event = z.object({
  kind: z.literal('EVENT'),
  title: z.string().trim().min(1).max(TITLE_MAX),
  description: z.string().trim().min(1).max(DESCRIPTION_MAX),
  category: z.string().trim().min(1).max(120),
  eventType: z.enum(['WORKSHOP', 'SEMINAR', 'CONFERENCE', 'RETREAT', 'WEBINAR', 'COMMUNITY_EVENT']),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  location: z.string().trim().max(300).nullable().optional(),
  capacity: z.coerce.number().int().min(1).max(100_000).nullable().optional(),
  isFree: z.boolean(),
  ticketTiers: z.string().trim().max(2000).nullable().optional(),
})

const Body = z.discriminatedUnion('kind', [Program, Event])

async function requireCoachUser() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  return { userId: user.id }
}

export async function GET(request: NextRequest) {
  const auth = await requireCoachUser()
  if ('error' in auth) return auth.error

  const kind = new URL(request.url).searchParams.get('kind')
  try {
    if (kind === 'PROGRAM') {
      return NextResponse.json({ listings: await listCoachPrograms(auth.userId) })
    }
    if (kind === 'EVENT') {
      return NextResponse.json({ listings: await listCoachEvents(auth.userId) })
    }
    const [programs, events] = await Promise.all([
      listCoachPrograms(auth.userId),
      listCoachEvents(auth.userId),
    ])
    return NextResponse.json({ listings: [...programs, ...events] })
  } catch (error) {
    console.error('[coach-listings] read failed', error)
    return NextResponse.json({ error: 'Could not load your listings' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireCoachUser()
  if ('error' in auth) return auth.error

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = Body.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Check the form and try again.' },
      { status: 400 }
    )
  }

  try {
    const created =
      parsed.data.kind === 'PROGRAM'
        ? await createProgramListing(auth.userId, parsed.data)
        : await createEventListing(auth.userId, {
            ...parsed.data,
            // zod has already coerced these; narrow for the lib's Date type.
            startDate: parsed.data.startDate,
            endDate: parsed.data.endDate,
          })

    // Tell the admins there is something to review. Best-effort: a failed
    // notification must not undo a submission the coach has been told landed.
    void notifyAdmins(parsed.data.kind, parsed.data.title)

    return NextResponse.json(
      {
        id: created.listing.id,
        promotionRequestId: created.promotion.id,
        isFree: parsed.data.isFree,
      },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof ListingError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error('[coach-listings] create failed', error)
    return NextResponse.json({ error: 'Could not submit your listing' }, { status: 500 })
  }
}

/**
 * Notifies reviewers that the queue has something in it.
 *
 * Fire-and-forget on purpose: the coach's submission is already committed, and
 * blocking her response on an admin fan-out would make her wait for something
 * that is not about her.
 */
async function notifyAdmins(kind: string, title: string): Promise<void> {
  try {
    const admins = await prisma.user.findMany({
      where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, isActive: true },
      select: { id: true },
      take: 25,
    })
    await Promise.allSettled(
      admins.map((admin) =>
        notify({
          userId: admin.id,
          category: 'moderation',
          title: `New ${kind === 'EVENT' ? 'event' : 'program'} to review`,
          message: `"${title}" was submitted for the public directory.`,
          link: '/admin/promotions',
        })
      )
    )
  } catch {
    console.warn('[coach-listings] admin notification failed')
  }
}
