import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import {
  MEMBER_NOTE_MAX,
  draftNote,
  listForMember,
  releaseNote,
  revokeNote,
} from '@/lib/counselor/session-notes'

export const dynamic = 'force-dynamic'

/**
 * The member's side of between-sessions notes.
 *
 * Drafting, releasing and withdrawing all live here and nowhere else: the note
 * crosses from the member's own ChatRestore lane into their counselor's
 * clinical one, so the only hand that may move it is the member's. There is
 * deliberately no admin or counselor route that releases on their behalf.
 */

async function currentUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  return user?.id ?? null
}

const DRAFT_STATUS: Record<string, number> = {
  user_not_found: 401,
  session_not_found: 404,
  not_active: 409,
  not_your_session: 403,
  no_case_profile: 409,
  context_not_personal: 409,
  draft_already_open: 409,
}

const DRAFT_MESSAGE: Record<string, string> = {
  user_not_found: 'Please sign in again.',
  session_not_found: 'No such counselling engagement.',
  not_active: 'This engagement is not active, so a note cannot be drafted for it.',
  not_your_session: 'This engagement is not yours.',
  no_case_profile: 'There is nothing to summarise yet. Use ChatRestore first.',
  context_not_personal:
    'Notes can only be drawn from your own personal-support conversations.',
  draft_already_open: 'You already have a draft for this engagement. Release or discard it first.',
}

const ACTION_STATUS: Record<string, number> = {
  not_found: 404,
  not_yours: 403,
  illegal_transition: 409,
  session_not_active: 409,
}

const ACTION_MESSAGE: Record<string, string> = {
  not_found: 'No such note.',
  not_yours: 'This note is not yours.',
  illegal_transition: 'This note cannot be changed from its current state.',
  session_not_active: 'This engagement is no longer active, so the note cannot be released.',
}

/** GET /api/client/session-notes?sessionId=... -- your notes for one engagement. */
export async function GET(req: Request) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const sessionId = new URL(req.url).searchParams.get('sessionId')
  const parsed = z.string().uuid().safeParse(sessionId)
  if (!parsed.success) {
    return NextResponse.json({ error: 'A sessionId is required.' }, { status: 400 })
  }

  const notes = await listForMember({ actingUserId: userId, counselingSessionId: parsed.data })
  return NextResponse.json({ notes })
}

const draftSchema = z.object({
  sessionId: z.string().uuid(),
  /** Optional covering message, in the member's own words. */
  memberNote: z.string().trim().max(MEMBER_NOTE_MAX).optional(),
})

/**
 * POST /api/client/session-notes -- draft a note. Shares nothing.
 *
 * A draft is visible only to the member who created it. Releasing it is a
 * separate, explicit act (PATCH below), because "drafted" and "disclosed to my
 * therapist" must never be the same button.
 */
export async function POST(req: Request) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = draftSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please check the note fields.' }, { status: 400 })
  }

  const result = await draftNote({
    actingUserId: userId,
    counselingSessionId: parsed.data.sessionId,
    memberNote: parsed.data.memberNote ?? null,
  })
  if (!result.ok) {
    return NextResponse.json(
      { error: DRAFT_MESSAGE[result.reason], reason: result.reason },
      { status: DRAFT_STATUS[result.reason] }
    )
  }
  return NextResponse.json(
    { noteId: result.noteId, periodStart: result.periodStart, periodEnd: result.periodEnd },
    { status: 201 }
  )
}

const actionSchema = z.object({
  noteId: z.string().uuid(),
  action: z.enum(['release', 'revoke']),
})

/** PATCH /api/client/session-notes -- release a draft, or withdraw a released note. */
export async function PATCH(req: Request) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = actionSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A noteId and action are required.' }, { status: 400 })
  }

  const result =
    parsed.data.action === 'release'
      ? await releaseNote({ noteId: parsed.data.noteId, actingUserId: userId })
      : await revokeNote({ noteId: parsed.data.noteId, actingUserId: userId })

  if (!result.ok) {
    return NextResponse.json(
      { error: ACTION_MESSAGE[result.reason], reason: result.reason },
      { status: ACTION_STATUS[result.reason] }
    )
  }
  return NextResponse.json({ ok: true })
}
