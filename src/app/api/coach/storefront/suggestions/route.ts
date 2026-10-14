/**
 * POST /api/coach/storefront/suggestions -- My Bookings section 6 (spec 6.2).
 * Runs one suggestions pass over the signed-in coach's own storefront numbers.
 * 409 below the activity floor, 429 past the daily quota; an AI outage or an
 * unusable reply maps to 503 / 502 through handle().
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { handle, requireActor, limitWrites } from '@/lib/coach-storefront/http'
import { generateSuggestions } from '@/lib/coach-storefront/suggestions'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST() {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'storefront-suggestions', 5)
    const suggestions = await generateSuggestions(actor.userId)
    return NextResponse.json({ suggestions })
  })
}
