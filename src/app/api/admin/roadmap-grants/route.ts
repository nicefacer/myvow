import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { generatePassword, hashPassword, serialiseGrant } from '@/lib/roadmap-access'

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']

/**
 * Role comes from the database, never from the JWT alone.
 *
 * A token minted before a demotion still carries the old role, and this
 * endpoint mints credentials to an unreleased product roadmap.
 */
async function requireAdmin() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true },
  })
  if (!user || !ADMIN_ROLES.includes(user.role)) return null
  return user
}

export async function GET() {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Not permitted.' }, { status: 403 })

  const grants = await prisma.roadmapAccessGrant.findMany({ orderBy: { createdAt: 'desc' } })
  return NextResponse.json({ grants: grants.map(serialiseGrant) })
}

export async function POST(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Not permitted.' }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const label = typeof body.label === 'string' ? body.label.trim() : ''
  if (!label || label.length > 120)
    return NextResponse.json({ error: 'A label of 1-120 characters is required.' }, { status: 400 })

  const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null
  if (expiresAt && Number.isNaN(expiresAt.getTime()))
    return NextResponse.json({ error: 'expiresAt is not a valid date.' }, { status: 400 })

  const password = generatePassword()
  const grant = await prisma.roadmapAccessGrant.create({
    data: {
      label,
      passwordHash: await hashPassword(password),
      issuedByUserId: admin.id,
      expiresAt,
    },
  })

  // The only moment the plaintext exists outside the admin's clipboard. It is
  // not stored, so it cannot be shown again.
  return NextResponse.json({ grant: serialiseGrant(grant), password })
}

export async function DELETE(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Not permitted.' }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  if (typeof body.id !== 'string')
    return NextResponse.json({ error: 'id is required.' }, { status: 400 })

  // updateMany with revokedAt:null makes a double-revoke a no-op rather than
  // moving the timestamp forward and losing when access actually ended.
  await prisma.roadmapAccessGrant.updateMany({
    where: { id: body.id, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  return NextResponse.json({ ok: true })
}
