import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import {
  readDoctrinalProfile,
  upsertDoctrinalProfile,
  MAX_GUIDANCE_LENGTH,
} from '@/lib/church/doctrinal-profile'

/**
 * A church's doctrinal profile, managed by that church's admin.
 *
 * GET reads it (including an inactive draft); PUT creates or updates it. The
 * profile shapes ChatRestore's tone for this church's members but can never
 * override the safety or scripture constraints -- that guarantee lives in how
 * it is injected (src/lib/church/doctrinal-profile.ts), not in who may edit it.
 */
async function requireChurchAdmin(email: string | null | undefined, churchId: string) {
  if (!email) return null
  const actor = await membershipFor(email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) return null
  return actor
}

export async function GET(_req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  const actor = await requireChurchAdmin(session?.user?.email, churchId)
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  return NextResponse.json({ profile: await readDoctrinalProfile(churchId) })
}

const putSchema = z.object({
  tradition: z.string().trim().max(120).nullish(),
  guidance: z.string().trim().min(1).max(MAX_GUIDANCE_LENGTH),
  active: z.boolean().default(false),
})

export async function PUT(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  const actor = await requireChurchAdmin(session?.user?.email, churchId)
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = putSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'A guidance text is required.', issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const profile = await upsertDoctrinalProfile(
    churchId,
    { tradition: parsed.data.tradition ?? null, guidance: parsed.data.guidance, active: parsed.data.active },
    actor.userId
  )
  return NextResponse.json({ profile })
}
