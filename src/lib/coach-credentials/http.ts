/**
 * HTTP plumbing for the coach-credentials routes: reuse the course-builder
 * actor/rate-limit/parse helpers, map CredentialError to a status, and resolve
 * the caller's coach profile (403 if they have none).
 */
import { NextResponse } from 'next/server'
import { handle as baseHandle, HttpError, requireActor } from '@/lib/course-builder/http'
import { resolveProfile, CredentialError } from './credentials'

export { HttpError, requireActor, limitWrites, parseBody } from '@/lib/course-builder/http'

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  return baseHandle(async () => {
    try {
      return await fn()
    } catch (err) {
      if (err instanceof CredentialError) {
        return NextResponse.json({ error: err.message }, { status: err.status })
      }
      throw err
    }
  })
}

export async function requireOwnerProfile(): Promise<{ userId: string; profileId: string }> {
  const actor = await requireActor()
  const profile = await resolveProfile(actor.userId)
  if (!profile) throw new HttpError(403, 'You do not have a coach profile yet.')
  return { userId: actor.userId, profileId: profile.id }
}
