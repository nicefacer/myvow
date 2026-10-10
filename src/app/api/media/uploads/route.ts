import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createUpload } from '@/lib/storage/media-service'
import { EGRESS_ONLY_PURPOSES, isMediaPurpose, isSafeScopeId, type MediaPurpose } from '@/lib/storage/media-policy'
import { handle, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

const schema = z.object({
  purpose: z
    .string()
    .refine(isMediaPurpose, 'Unknown upload purpose')
    // Egress-only purposes (prayer-recording, testimonial-video) are written by
    // the LiveKit webhook server-side; a browser may never create them.
    .refine((p) => !EGRESS_ONLY_PURPOSES.has(p as MediaPurpose), 'Unknown upload purpose'),
  // A generated id only -- a UUID (course scopes) or a cuid (coach product
  // and covenant community room scopes). Matches the same check mediaKey()
  // enforces server-side, so a cuid-scoped purpose (e.g. community-image
  // against a room id) is not rejected here before it ever reaches that check.
  scopeId: z.string().min(1).max(64).refine(isSafeScopeId, 'Invalid scopeId'),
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
