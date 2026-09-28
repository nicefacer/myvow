import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody, HttpError } from '@/lib/coach-credentials/http'
import { attachProof } from '@/lib/coach-credentials/credentials'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ credentialId: string }> }

const schema = z.object({ mediaObjectId: z.string().uuid() })

/** POST /api/coach/credentials/[credentialId]/proof — attach a completed upload. */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-credentials')
    const { profileId } = await requireOwnerProfile()
    const { credentialId } = await params
    const { mediaObjectId } = await parseBody(req, schema)
    const ok = await attachProof(profileId, credentialId, mediaObjectId)
    if (!ok) throw new HttpError(404, 'Credential not found.')
    return NextResponse.json({ ok: true })
  })
}
