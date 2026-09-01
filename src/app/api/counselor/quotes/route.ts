import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { counselorForEmail } from '@/lib/pricing/redeem'
import { hashScope } from '@/lib/escrow/scope'

const bodySchema = z.object({
  clientEmail: z.string().email(),
  title: z.string().min(3).max(150),
  description: z.string().max(2000).optional(),
  amountCents: z.number().int().min(0).max(100_000_00),
  currency: z.string().length(3).default('USD'),
  includedDeliverables: z.string().min(20).max(4000),
  exclusions: z.string().min(10).max(4000),
  expiresInDays: z.number().int().min(1).max(60).default(14),
})

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const counselor = await counselorForEmail(session.user.email)
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid quote' },
      { status: 400 }
    )
  }

  // The quote is keyed on the client's subject token, not their user id.
  const client = await prisma.user.findUnique({
    where: { email: parsed.data.clientEmail },
    select: { subjectId: true },
  })
  if (!client?.subjectId) {
    return NextResponse.json(
      { error: 'No MyVow account found for that email address.' },
      { status: 404 }
    )
  }

  const quote = await prisma.serviceQuote.create({
    data: {
      counselorId: counselor.id,
      subjectId: client.subjectId,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      amountCents: parsed.data.amountCents,
      currency: parsed.data.currency,
      includedDeliverables: parsed.data.includedDeliverables,
      exclusions: parsed.data.exclusions,
      // Same construction as a scope agreement: what was promised is hashed so
      // it cannot be rewritten after the fact.
      contentHash: hashScope(parsed.data.includedDeliverables, parsed.data.exclusions),
      expiresAt: new Date(Date.now() + parsed.data.expiresInDays * 86_400_000),
    },
    select: { id: true, title: true, amountCents: true, expiresAt: true },
  })

  return NextResponse.json(quote, { status: 201 })
}
