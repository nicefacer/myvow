import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody } from '@/lib/coach-credentials/http'
import { listCredentials, createCredential } from '@/lib/coach-credentials/credentials'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const { profileId } = await requireOwnerProfile()
    return NextResponse.json({ credentials: await listCredentials(profileId) })
  })
}

const createSchema = z.object({
  kind: z.enum(['CERTIFICATION', 'AWARD']),
  title: z.string().trim().min(1).max(160),
  issuer: z.string().trim().max(160).nullable().optional(),
  issuedOn: z.coerce.date().nullable().optional(),
  expiresOn: z.coerce.date().nullable().optional(),
  referenceId: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  isPublished: z.boolean().optional(),
})

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-credentials')
    const { profileId } = await requireOwnerProfile()
    const input = await parseBody(req, createSchema)
    const credential = await createCredential(profileId, {
      kind: input.kind,
      title: input.title,
      issuer: input.issuer ?? null,
      issuedOn: input.issuedOn ?? null,
      expiresOn: input.expiresOn ?? null,
      referenceId: input.referenceId ?? null,
      description: input.description ?? null,
      isPublished: input.isPublished,
    })
    return NextResponse.json({ credential }, { status: 201 })
  })
}
