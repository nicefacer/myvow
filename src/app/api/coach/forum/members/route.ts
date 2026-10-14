import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerForum, requireActor, limitWrites, parseBody } from '@/lib/coach-forum/http'
import { listMembers, addMemberByEmail } from '@/lib/coach-forum/forum'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const { forumId } = await requireOwnerForum()
    return NextResponse.json({ members: await listMembers(forumId) })
  })
}

const addSchema = z.object({ email: z.string().trim().email().max(200) })

/** POST /api/coach/forum/members — add a client by email. */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const { email } = await parseBody(req, addSchema)
    const member = await addMemberByEmail(forumId, email)
    return NextResponse.json({ member }, { status: 201 })
  })
}
