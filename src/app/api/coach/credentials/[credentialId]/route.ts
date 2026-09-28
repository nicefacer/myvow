import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody, HttpError } from '@/lib/coach-credentials/http'
import { updateCredential, deleteCredential } from '@/lib/coach-credentials/credentials'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ credentialId: string }> }

const patchSchema = z
  .object({
    kind: z.enum(['CERTIFICATION', 'AWARD']),
    title: z.string().trim().min(1).max(160),
    issuer: z.string().trim().max(160).nullable(),
    issuedOn: z.coerce.date().nullable(),
    expiresOn: z.coerce.date().nullable(),
    referenceId: z.string().trim().max(120).nullable(),
    description: z.string().trim().max(2000).nullable(),
    isPublished: z.boolean(),
  })
  .partial()

export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-credentials')
    const { profileId } = await requireOwnerProfile()
    const { credentialId } = await params
    const patch = await parseBody(req, patchSchema)
    const credential = await updateCredential(profileId, credentialId, patch)
    if (!credential) throw new HttpError(404, 'Credential not found.')
    return NextResponse.json({ credential })
  })
}

export async function DELETE(_req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-credentials')
    const { profileId } = await requireOwnerProfile()
    const { credentialId } = await params
    const ok = await deleteCredential(profileId, credentialId)
    if (!ok) throw new HttpError(404, 'Credential not found.')
    return NextResponse.json({ ok: true })
  })
}
