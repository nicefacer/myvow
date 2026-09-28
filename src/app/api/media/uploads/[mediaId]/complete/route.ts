import { NextResponse } from 'next/server'
import { completeUpload } from '@/lib/storage/media-service'
import { handle, limitWrites, requireActor } from '@/lib/course-builder/http'

type Params = { params: Promise<{ mediaId: string }> }

/** Confirm an upload finished and matches what was declared, then mark it READY. */
export async function POST(_req: Request, { params }: Params) {
  return handle(async () => {
    const { mediaId } = await params
    const actor = await requireActor()
    limitWrites(actor, 'media-upload', 60)
    return NextResponse.json(await completeUpload(actor, mediaId))
  })
}
