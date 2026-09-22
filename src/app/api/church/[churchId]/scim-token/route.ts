import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import { createScimToken } from '@/lib/scim/token'
import { logAudit } from '@/lib/audit'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'

/**
 * SCIM provisioning tokens for one church, managed by that church's admin.
 *
 * POST mints a token and returns the secret ONCE, with the SCIM base URL to
 * paste into the identity provider. GET lists the tokens as metadata only --
 * never a secret, which exists in plaintext for exactly one response. DELETE
 * revokes one. Minting and revoking are powerful (a token provisions the whole
 * roster), so both are written to the audit log.
 */
async function requireChurchAdmin(email: string | null | undefined, churchId: string) {
  if (!email) return null
  const actor = await membershipFor(email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) return null
  return actor
}

export async function POST(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  const actor = await requireChurchAdmin(session?.user?.email, churchId)
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = z
    .object({ label: z.string().trim().min(1).max(100) })
    .safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A label is required.' }, { status: 400 })
  }

  const token = await createScimToken(churchId, parsed.data.label, actor.userId)

  await logAudit({
    userId: actor.userId,
    userEmail: session!.user?.email ?? undefined,
    action: 'CREATE',
    entity: 'ScimToken',
    entityId: token.id,
    changes: { label: { new: parsed.data.label } },
    ipAddress: clientIpFrom(new Headers()) ?? undefined,
    userAgent: userAgentFrom(new Headers()) ?? undefined,
  })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
  return NextResponse.json(
    {
      id: token.id,
      label: token.label,
      // Shown once. It is never stored in plaintext and cannot be retrieved again.
      token: token.secret,
      scimBaseUrl: `${baseUrl}/api/scim/v2`,
      note: 'Copy this token now. It is shown only once; if you lose it, revoke it and mint another.',
    },
    { status: 201 }
  )
}

export async function GET(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  const actor = await requireChurchAdmin(session?.user?.email, churchId)
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const tokens = await prisma.scimToken.findMany({
    where: { churchId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, label: true, createdAt: true, lastUsedAt: true, revokedAt: true },
  })
  return NextResponse.json({ tokens })
}

export async function DELETE(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  const actor = await requireChurchAdmin(session?.user?.email, churchId)
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = z
    .object({ tokenId: z.string().min(1) })
    .safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'A tokenId is required.' }, { status: 400 })

  // Scoped to this church, so an admin cannot revoke another church's token by id.
  const result = await prisma.scimToken.updateMany({
    where: { id: parsed.data.tokenId, churchId, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  if (result.count === 0) {
    return NextResponse.json({ error: 'No active token with that id.' }, { status: 404 })
  }

  await logAudit({
    userId: actor.userId,
    userEmail: session!.user?.email ?? undefined,
    action: 'UPDATE',
    entity: 'ScimToken',
    entityId: parsed.data.tokenId,
    changes: { revokedAt: { new: 'now' } },
  })

  return NextResponse.json({ ok: true })
}
