/**
 * HTTP plumbing for /api/coach/schedule/*: reuse the course-builder actor,
 * rate-limit and parse helpers, map ScheduleError to its status, and gate on a
 * coach profile (fail closed: 401 signed out, 403 not a coach).
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle as baseHandle, HttpError, requireActor } from '@/lib/course-builder/http'
import { prisma } from '@/lib/prisma'
import { ScheduleError } from './schedule'

export { HttpError, limitWrites, parseBody } from '@/lib/course-builder/http'

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  return baseHandle(async () => {
    try {
      return await fn()
    } catch (err) {
      if (err instanceof ScheduleError) {
        return NextResponse.json({ error: err.message }, { status: err.status })
      }
      throw err
    }
  })
}

/** The signed-in coach (must own a CoachProfile). */
export async function requireCoach() {
  const actor = await requireActor()
  const profile = await prisma.coachProfile.findUnique({
    where: { userId: actor.userId },
    select: { id: true },
  })
  if (!profile) throw new HttpError(403, 'You do not have a coach profile yet.')
  return actor
}

/** Optional http(s) URL (blank allowed). Rejects javascript:, data: and other schemes. */
export const optionalHttpUrl = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) => {
      if (v === '') return true
      try {
        const u = new URL(v)
        return u.protocol === 'http:' || u.protocol === 'https:'
      } catch {
        return false
      }
    },
    { message: 'Must be an http(s) URL.' }
  )
  .nullable()
  .optional()
