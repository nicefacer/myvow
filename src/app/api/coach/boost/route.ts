/**
 * /api/coach/boost -- a coach's storefront boost (spec 6.4).
 *   PATCH { optIn }  the Settings switch.
 *   POST  { note? }  ask for a boost; an admin reviews it before she can pay.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { requestCoachBoost, setBoostOptIn } from '@/lib/coach-storefront/boost'

export const dynamic = 'force-dynamic'

export async function PATCH(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-boost', 20)
    const { optIn } = await parseBody(req, z.object({ optIn: z.boolean() }))
    await setBoostOptIn(actor.userId, optIn)
    return NextResponse.json({ optIn })
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-boost', 5)
    const { note } = await parseBody(req, z.object({ note: z.string().trim().max(1000).default('') }))
    const request = await requestCoachBoost(actor.userId, note)
    return NextResponse.json({ request }, { status: 201 })
  })
}
