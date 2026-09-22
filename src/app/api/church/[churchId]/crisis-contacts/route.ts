import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import {
  listChurchCrisisContacts,
  createChurchCrisisContact,
  deleteChurchCrisisContact,
} from '@/lib/church/crisis-contacts'

/**
 * A church's crisis contacts, managed by that church's admin.
 *
 * These are shown to the church's own members on the crisis screen. Managing
 * them tells the admin nothing about any member -- the rows are the church's
 * static configuration, never a record of who was in crisis.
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

  return NextResponse.json({ contacts: await listChurchCrisisContacts(churchId) })
}

const createSchema = z
  .object({
    label: z.string().trim().min(1).max(120),
    phone: z.string().trim().max(40).nullish(),
    url: z.string().trim().url().max(300).nullish(),
    detail: z.string().trim().max(200).nullish(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .refine((v) => Boolean(v.phone) || Boolean(v.url), {
    message: 'A phone number or a URL is required.',
  })

export async function POST(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  const actor = await requireChurchAdmin(session?.user?.email, churchId)
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = createSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please check the contact fields.', issues: parsed.error.flatten() }, { status: 400 })
  }

  const result = await createChurchCrisisContact(churchId, parsed.data)
  if (!result.ok) {
    return NextResponse.json({ error: 'A phone number or a URL is required.' }, { status: 400 })
  }
  return NextResponse.json({ id: result.id }, { status: 201 })
}

export async function DELETE(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  const actor = await requireChurchAdmin(session?.user?.email, churchId)
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = z.object({ id: z.string().uuid() }).safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'A contact id is required.' }, { status: 400 })

  const removed = await deleteChurchCrisisContact(churchId, parsed.data.id)
  if (!removed) return NextResponse.json({ error: 'No such contact.' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
