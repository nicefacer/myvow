import { NextResponse } from 'next/server'
import { z } from 'zod'
import { currentUserId } from '@/lib/prayer/route-user'
import { scheduleSession } from '@/lib/prayer/sessions'

const bodySchema = z.object({ scheduledAt: z.coerce.date() })

/** POST schedules a live session -- circle leader only (404 for anyone else). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A valid scheduledAt is required.' }, { status: 400 })

  const result = await scheduleSession(id, userId, parsed.data.scheduledAt)
  if (!result.ok) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ session: result.session }, { status: 201 })
}
