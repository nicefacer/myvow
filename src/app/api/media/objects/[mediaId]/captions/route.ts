import { NextResponse } from 'next/server'
import { currentCourseActor } from '@/lib/course-builder/access'
import { handle, HttpError, limitWrites, requireActor } from '@/lib/course-builder/http'
import { attachCaptions, readCaptions, removeCaptions } from '@/lib/storage/captions'
import { maxBytesFor } from '@/lib/storage/media-policy'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ mediaId: string }> }

/**
 * A video's caption track (WebVTT), for a <track> element.
 *
 * GET/HEAD: anyone who may watch the video (the same check as the video
 * itself). Served from this origin rather than redirected to storage, because
 * a <track> from another origin needs CORS on the bucket. 404 when the video
 * has no captions, so the player can leave the track off.
 * PUT: the video's uploader (or an editor of the course it belongs to) sends
 * the caption file as the request body, WebVTT or SRT; it is parsed and stored
 * as clean WebVTT. DELETE removes it.
 */
async function serve(params: Params['params'], head: boolean) {
  return handle(async () => {
    const { mediaId } = await params
    const viewer = await currentCourseActor()
    const vtt = await readCaptions(viewer, mediaId)
    if (vtt === null) return NextResponse.json({ error: 'This video has no captions.' }, { status: 404 })
    return new NextResponse(head ? null : vtt, {
      status: 200,
      headers: {
        'Content-Type': 'text/vtt; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-cache',
        'Content-Length': String(Buffer.byteLength(vtt, 'utf8')),
      },
    })
  })
}

export async function GET(_req: Request, { params }: Params) {
  return serve(params, false)
}

export async function HEAD(_req: Request, { params }: Params) {
  return serve(params, true)
}

export async function PUT(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'video-captions', 30)
    const { mediaId } = await params
    const declared = Number(req.headers.get('content-length') ?? '0')
    if (declared > maxBytesFor('video-captions')) throw new HttpError(413, 'The caption file is too large.')
    const body = await req.text()
    if (!body.trim()) throw new HttpError(400, 'The caption file is empty.')
    const result = await attachCaptions(actor, mediaId, body)
    return NextResponse.json({ hasCaptions: true, cues: result.cues })
  })
}

export async function DELETE(_req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'video-captions', 30)
    const { mediaId } = await params
    await removeCaptions(actor, mediaId)
    return NextResponse.json({ hasCaptions: false })
  })
}
