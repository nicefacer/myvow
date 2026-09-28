import { NextResponse } from 'next/server'
import { currentCourseActor } from '@/lib/course-builder/access'
import { signedReadUrl } from '@/lib/storage/media-service'
import { handle } from '@/lib/course-builder/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ mediaId: string }> }

/**
 * Serve a stored file: check the viewer may read it, then redirect to a
 * short-lived presigned URL. Signed-out viewers are allowed through to the
 * check, because some media (a published course's cover) is public.
 */
export async function GET(_req: Request, { params }: Params) {
  return handle(async () => {
    const { mediaId } = await params
    const viewer = await currentCourseActor()
    const url = await signedReadUrl(viewer, mediaId)
    const res = NextResponse.redirect(url, 302)
    // The signed URL expires in minutes; never let a cache hand it out later.
    res.headers.set('Cache-Control', 'private, no-store')
    res.headers.set('Referrer-Policy', 'no-referrer')
    return res
  })
}
