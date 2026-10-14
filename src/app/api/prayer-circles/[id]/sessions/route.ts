import { NextResponse } from 'next/server'
import { z } from 'zod'
import { currentUserId } from '@/lib/prayer/route-user'
import { scheduleSession } from '@/lib/prayer/sessions'

// Accept only an ISO string / epoch-ms number (never null/undefined/boolean, which
// z.coerce.date() would turn into the epoch), and require a not-in-the-past time.
const bodySchema = z.object({
  scheduledAt: z
    .union([z.string().min(1), z.number()])
    .pipe(z.coerce.date())
    .refine((d) => d instanceof Date && d.getTime() > Date.now() - 60_000, 'scheduledAt must be in the future'),
  recordRequested: z.boolean().optional(),
})

/** POST schedules a live session -- circle leader only (404 for anyone else). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'A valid scheduledAt is required.' },
      { status: 400 }
    )
  }

  const result = await scheduleSession(id, userId, parsed.data.scheduledAt, {
    recordRequested: parsed.data.recordRequested,
  })
  if (!result.ok) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ session: result.session }, { status: 201 })
}
