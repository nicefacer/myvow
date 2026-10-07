import { NextResponse } from 'next/server'
import { handle, requireCoach, limitWrites } from '@/lib/coach/schedule-http'
import { removeTimeOff } from '@/lib/coach/schedule'

export const dynamic = 'force-dynamic'

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const actor = await requireCoach()
    limitWrites(actor, 'coach-schedule')
    const { id } = await ctx.params
    await removeTimeOff(actor.userId, id)
    return NextResponse.json({ ok: true })
  })
}
