import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import {
  generatePassword,
  hashPassword,
  parseGrantExpiry,
  serialiseGrant,
} from '@/lib/access-grants'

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

  const grants = await prisma.contentAccessGrant.findMany({ orderBy: { createdAt: 'desc' } })
  return NextResponse.json({ grants: grants.map(serialiseGrant) })
}

export async function POST(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Not permitted.' }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const label = typeof body.label === 'string' ? body.label.trim() : ''
  if (!label || label.length > 120)
    return NextResponse.json({ error: 'A label of 1-120 characters is required.' }, { status: 400 })

  // A bare YYYY-MM-DD resolves to the END of the chosen day. parseGrantExpiry
  // records why: read as the first instant instead, a grant dated today was
  // expired before the admin finished copying its password.
  const rawExpiry = typeof body.expiresAt === 'string' ? body.expiresAt : ''
  const expiresAt = rawExpiry ? parseGrantExpiry(rawExpiry) : null
  if (rawExpiry && !expiresAt)
    return NextResponse.json({ error: 'expiresAt is not a valid date.' }, { status: 400 })

  // Same reasoning as the empty-scopes check below: a grant that is dead on
  // arrival hands someone a password that never works, and the unlock page
  // deliberately cannot tell them why -- it says only that the password is
  // not valid, which sent us looking at bcrypt instead of at this field.
  if (expiresAt && expiresAt <= new Date())
    return NextResponse.json(
      { error: 'That expiry date has already passed. Choose a later date, or leave it blank.' },
      { status: 400 }
    )

  // A grant that opens nothing is almost certainly a mistake in the form, and
  // it would hand someone a password that silently never works.
  const allowed = ['ROADMAP', 'MILESTONES']
  const scopes: string[] = Array.isArray(body.scopes)
    ? body.scopes.filter((v: unknown) => typeof v === 'string' && allowed.includes(v))
    : []
  if (scopes.length === 0)
    return NextResponse.json(
      { error: 'Choose at least one page this password should open.' },
      { status: 400 }
    )

  const password = generatePassword()
  const grant = await prisma.contentAccessGrant.create({
    data: {
      label,
      passwordHash: await hashPassword(password),
      issuedByUserId: admin.id,
      scopes: scopes as ('ROADMAP' | 'MILESTONES')[],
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
  await prisma.contentAccessGrant.updateMany({
    where: { id: body.id, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  return NextResponse.json({ ok: true })
}
