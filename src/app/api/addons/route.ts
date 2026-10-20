/**
 * /api/addons -- a buyer asks for more work, and sees what has been asked
 * (plan task C1; decision D12, amendment M8).
 *
 *   GET  ?surface=&id=   every add-on on that job, for either party.
 *   POST { surface, id, request }   ask for one.
 *
 * The seller's answer and the buyer's acceptance are at
 * /api/addons/[addOnId], so each move belongs to the person making it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { AddOnRefused, askForAddOn, listAddOns } from '@/lib/addons/addons'

const surfaceSchema = z.enum(['ESCROW', 'COACH_ORDER'])

const bodySchema = z.object({
  surface: surfaceSchema,
  id: z.string().trim().min(1).max(64),
  request: z.string().min(10).max(2000),
})

async function caller(): Promise<{ id: string } | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
}

export async function GET(req: Request) {
  const user = await caller()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const params = new URL(req.url).searchParams
  const parsed = surfaceSchema.safeParse(params.get('surface'))
  const id = (params.get('id') ?? '').trim()
  if (!parsed.success || !id) {
    return NextResponse.json({ error: 'Name the job you are asking about.' }, { status: 400 })
  }
  const addOns = await listAddOns({ parentSurface: parsed.data, parentSurfaceId: id, viewerUserId: user.id })
  return NextResponse.json({ addOns })
}

export async function POST(req: Request) {
  const user = await caller()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Say which job this is about and what you would like added.' },
      { status: 400 }
    )
  }

  try {
    const result = await askForAddOn({
      parentSurface: parsed.data.surface,
      parentSurfaceId: parsed.data.id,
      buyerUserId: user.id,
      request: parsed.data.request,
    })
    return NextResponse.json({ ok: true, ...result }, { status: 201 })
  } catch (error) {
    if (error instanceof AddOnRefused) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    console.error('[addons] an add-on request failed', error)
    return NextResponse.json({ error: 'Could not send that request.' }, { status: 500 })
  }
}
