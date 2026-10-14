/**
 * HTTP plumbing for the Slice 20b booking routes. Wraps the Slice 20a
 * schedule-http `handle` (which already maps HttpError / ScheduleError and hides
 * unexpected errors) and additionally maps BookingError and
 * DirectConversationError to their own status.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { handle as scheduleHandle } from './schedule-http'
import { BookingError } from './booking'
import { DirectConversationError } from '@/lib/chat/direct'

export { HttpError, limitWrites, parseBody, requireCoach, optionalHttpUrl } from './schedule-http'
export { requireActor } from '@/lib/course-builder/http'

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  return scheduleHandle(async () => {
    try {
      return await fn()
    } catch (err) {
      if (err instanceof BookingError || err instanceof DirectConversationError) {
        return NextResponse.json({ error: err.message }, { status: err.status })
      }
      throw err
    }
  })
}
