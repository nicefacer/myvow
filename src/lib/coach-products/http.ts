/**
 * HTTP plumbing for the coach-products routes.
 *
 * Reuses the course-builder helpers (actor, JSON parsing, rate limiting) and
 * adds two things this family needs: a wrapper that maps the coach-products
 * domain errors onto HTTP status codes, and a resolver that turns a signed-in
 * coach into the profile that owns their products.
 */
import { NextResponse } from 'next/server'
import { handle as baseHandle, HttpError, requireActor } from '@/lib/course-builder/http'
import { resolveOwnerProfile, ProductValidationError } from './products'
import { ReviewValidationError } from './reviews'

export { HttpError, requireActor, limitWrites, parseBody } from '@/lib/course-builder/http'

/**
 * Like the course-builder `handle`, but also turns a ProductValidationError
 * into 422 (the product is not ready to publish / a field is invalid) and a
 * ReviewValidationError into 400.
 */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  return baseHandle(async () => {
    try {
      return await fn()
    } catch (err) {
      if (err instanceof ProductValidationError) {
        return NextResponse.json({ error: err.message, field: err.field }, { status: 422 })
      }
      if (err instanceof ReviewValidationError) {
        return NextResponse.json({ error: err.message }, { status: 400 })
      }
      throw err
    }
  })
}

/**
 * The coach profile that owns the signed-in caller's products. Throws 403 if
 * the caller has no coach profile — only coaches have a storefront to manage.
 */
export async function requireOwnerProfile(): Promise<{ userId: string; profileId: string }> {
  const actor = await requireActor()
  const profile = await resolveOwnerProfile(actor.userId)
  if (!profile) {
    throw new HttpError(403, 'You do not have a coach profile yet.')
  }
  return { userId: actor.userId, profileId: profile.id }
}
