import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { readForCounselor } from '@/lib/counselor/session-notes'

export const dynamic = 'force-dynamic'

/**
 * GET /api/counselor/session-notes/[noteId] -- open one released note.
 *
 * This is the read that gets logged, append-only, before the body is returned.
 * If the log cannot be written the read does not happen: an unrecorded
 * disclosure of a member's clinical content is worse than an error the
 * counselor retries.
 *
 * `not_your_case` and `not_released` both answer 404, and the difference is
 * deliberately not reported. Distinguishing them would tell any approved
 * counselor whether a note id they guessed belongs to a real engagement, and
 * whether its member had released it -- an oracle for who is in counselling
 * with whom, which is the thing the pseudonymous subject token exists to
 * prevent. The member's withdrawal, in particular, must not be observable.
 */

async function actingCounselor(): Promise<{ id: string } | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return null
  const counselor = await prisma.counselor.findUnique({
    where: { userId: user.id },
    select: { id: true },
  })
  return counselor ? { id: counselor.id } : null
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ noteId: string }> }
) {
  const actor = await actingCounselor()
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { noteId } = await params
  const parsed = z.string().uuid().safeParse(noteId)
  if (!parsed.success) return NextResponse.json({ error: 'No such note.' }, { status: 404 })

  const result = await readForCounselor({ noteId: parsed.data, counselorId: actor.id })
  if (!result.ok) {
    return NextResponse.json({ error: 'No such note.' }, { status: 404 })
  }

  return NextResponse.json({
    body: result.body,
    periodStart: result.periodStart,
    periodEnd: result.periodEnd,
    generatorVersion: result.generatorVersion,
  })
}
