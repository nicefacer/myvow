import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { priorityFor, dueAtFor } from '@/lib/reviews/priority'
import { buildCaseBrief } from '@/lib/reviews/brief'

/**
 * A member asking for a person to look at their case.
 *
 * This shipped with no session check, taking `userId` from the request body.
 * Anyone on the internet could therefore write into a clinical record, and the
 * text they sent became what a staff reviewer read as that member's own words.
 * The 404 for an unknown profile was worse than the write: it answered, to an
 * unauthenticated caller, whether a given user was in marriage crisis
 * counselling.
 *
 * The subject now comes from the session and nowhere else, so the body cannot
 * assert whose case this is. The only thing a caller supplies is their own
 * note, which is bounded and stored as theirs.
 */
const BodySchema = z.object({
  /**
   * What the member wants the reviewer to focus on. Bounded because it is
   * displayed to staff, and unbounded free text written by one person and read
   * by another is worth a limit on its own.
   */
  summary: z.string().trim().min(1).max(2000),
})

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  const limited = rateLimit({ key: `request-review:${user.id}`, limit: 5, windowMs: 60_000 })
  if (!limited.success)
    return NextResponse.json(
      { error: 'Too many requests. Give it a moment.' },
      { status: 429 }
    )

  const parsed = BodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success)
    return NextResponse.json(
      { error: 'Please write a short note about what you would like reviewed.' },
      { status: 400 }
    )

  // The assessment comes back with the profile because the queue position is
  // decided here and nowhere else. Reading it later, off a joined row at render
  // time, would let a case change places after a reviewer had planned around it.
  // covenant_case_profiles is a Phase-1 RLS table (Slice 7); this is the
  // member reading their own case to request a review of it.
  const caseProfile = await withRls(user.id, 'MEMBER', (tx) =>
    tx.covenantCaseProfile.findUnique({
      where: { userId: user.id },
      select: {
        id: true,
        riskLevel: true,
        crisisClassification: true,
        activePathway: true,
        pathwayDay: true,
        assessmentData: true,
        knownFacts: true,
      },
    })
  )
  // 409 rather than 404: the member is asking about themselves, so this is a
  // state they can act on -- talk to the assistant first -- not a missing page.
  if (!caseProfile)
    return NextResponse.json(
      {
        error:
          'There is nothing to review yet. Start a conversation with ChatRestore, and you can ask for a person to look at it afterwards.',
      },
      { status: 409 }
    )

  // Someone in distress will press the button twice. A second PENDING row is
  // not a second reviewer -- it is the same request counted twice in a queue
  // staff work through by hand.
  const pending = await prisma.humanReview.findFirst({
    where: { caseProfileId: caseProfile.id, status: 'PENDING' },
    select: { id: true },
  })
  if (pending)
    return NextResponse.json({ alreadyPending: true, id: pending.id }, { status: 200 })

  const priority = priorityFor(caseProfile)

  // One clock for both columns. "createdAt" would otherwise be set by the
  // database a few milliseconds after "dueAt" was computed from this value,
  // and "how long did this tier actually allow" would stop being answerable by
  // subtracting one from the other.
  const askedAt = new Date()

  // AI-Assisted Clinical Case Brief: Synthesized structured clinical intake
  const brief = await buildCaseBrief(caseProfile, parsed.data.summary)

  const review = await prisma.humanReview.create({
    data: {
      caseProfileId: caseProfile.id,
      status: 'PENDING',
      priority,
      createdAt: askedAt,
      dueAt: dueAtFor(priority, askedAt),
      submittedSummary: parsed.data.summary,
      briefText: brief.briefText,
      briefGeneratedAt: brief.briefGeneratedAt,
      briefModel: brief.briefModel,
    },
    select: { id: true },
  })

  return NextResponse.json({ id: review.id }, { status: 201 })
}
