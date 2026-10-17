/**
 * PATCH /api/coach/testimonials/[id] -- publish or unpublish one testimonial
 * on the caller's own storefront.
 *
 * A storefront recording becomes an unpublished CoachTestimonial for the coach
 * to review (see the live testimonial flow), so she needs a way to put it up
 * or take it down. That is all this does: the body is written by whoever gave
 * the testimonial and is never editable here.
 *
 * The caller's profile id is passed into the WHERE rather than checked first,
 * so another coach's testimonial matches nothing and answers 404 -- the same
 * as an id that does not exist. A 403 would confirm the id belongs to somebody.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, HttpError, limitWrites, parseBody, requireActor, requireOwnerProfile } from '@/lib/coach-storefront/http'
import { setCoachTestimonialPublished } from '@/lib/testimonials/coach-testimonials'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

const bodySchema = z.object({ isPublished: z.boolean() })

export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-testimonials')
    const { profileId } = await requireOwnerProfile()
    const { id } = await params
    const { isPublished } = await parseBody(req, bodySchema)

    const changed = await setCoachTestimonialPublished(profileId, id, isPublished)
    if (!changed) throw new HttpError(404, 'Testimonial not found.')

    return NextResponse.json({ id, isPublished })
  })
}
