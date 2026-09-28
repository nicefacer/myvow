import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createUpload } from '@/lib/storage/media-service'
import { isMediaPurpose } from '@/lib/storage/media-policy'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

const schema = z.object({
  purpose: z.string().refine(isMediaPurpose, 'Unknown upload purpose'),
  scopeId: z.string().uuid(),
  contentType: z.string().min(3).max(100),
  sizeBytes: z.number().int().positive(),
  originalName: z.string().min(1).max(500),
})

/**
 * Start an upload: returns a short-lived presigned PUT URL. The browser
 * uploads the bytes straight to storage, then calls .../complete.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'media-upload', 60)
    const input = await parseBody(req, schema)
    const upload = await createUpload(actor, { ...input, purpose: input.purpose as never })
    return NextResponse.json(upload, { status: 201 })
  })
}
