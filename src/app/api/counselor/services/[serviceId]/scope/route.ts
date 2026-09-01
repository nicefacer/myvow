import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { hashScope } from '@/lib/escrow/scope'

const bodySchema = z.object({
  includedDeliverables: z.string().min(20).max(4000),
  exclusions: z.string().min(10).max(4000),
})

/**
 * Publishes a new scope agreement version.
 *
 * Never edits: a new version is inserted and the previous one retired, so a
 * booking made under the old text keeps pointing at the old text. That is what
 * stops a counselor rewriting the deliverable after a client complains.
 */
export async function POST(req: Request, { params }: { params: Promise<{ serviceId: string }> }) {
  const { serviceId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Describe both what is included and what is not.' },
      { status: 400 }
    )
  }

  const service = await prisma.coachService.findUnique({
    where: { id: serviceId },
    select: { id: true, profile: { select: { userId: true } } },
  })
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!service || service.profile.userId !== user?.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const latest = await prisma.serviceScopeAgreement.findFirst({
    where: { serviceId },
    orderBy: { version: 'desc' },
    select: { id: true, version: true },
  })

  const created = await prisma.$transaction(async (tx) => {
    if (latest) {
      await tx.serviceScopeAgreement.update({
        where: { id: latest.id },
        data: { retiredAt: new Date() },
      })
    }
    return tx.serviceScopeAgreement.create({
      data: {
        serviceId,
        version: (latest?.version ?? 0) + 1,
        includedDeliverables: parsed.data.includedDeliverables,
        exclusions: parsed.data.exclusions,
        contentHash: hashScope(parsed.data.includedDeliverables, parsed.data.exclusions),
        effectiveFrom: new Date(),
      },
      select: { id: true, version: true },
    })
  })

  return NextResponse.json(created, { status: 201 })
}
