import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { findUserIdByEmail } from '@/lib/identity'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = session.user as any
  if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const page = parseInt(searchParams.get('page') ?? '1')
  const limit = parseInt(searchParams.get('limit') ?? '20')
  const role = searchParams.get('role')
  const isStaff = searchParams.get('isStaff')
  const isCoach = searchParams.get('isCoach')
  const isAmbassador = searchParams.get('isAmbassador')
  const search = searchParams.get('search')

  const where: any = {}
  if (role) where.role = role
  if (isStaff === 'true') where.isStaff = true
  if (isCoach === 'true') where.isCoach = true
  if (isAmbassador === 'true') where.isAmbassador = true
  if (search) {
    // Substring name/email search cannot survive the plaintext drop: sealed
    // names are AES ciphertext, not substring-searchable, and the email blind
    // index is exact-match only. So search resolves an exact email through the
    // blind index (the one identity lookup that works after the drop) and
    // filters to that account; anything that is not a full email matches
    // nobody rather than silently scanning plaintext that is on its way out.
    const matchedId = await findUserIdByEmail(search.trim())
    where.id = matchedId ?? '__no_such_user__'
  }

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      // Names are not returned. A row is a pseudonymous handle (id) plus its
      // non-identity fields; the client reveals a name on demand, recorded.
      select: { id: true, role: true, avatar: true, emailVerified: true, isStaff: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.user.count({ where }),
  ])

  return NextResponse.json({ users, total, page, totalPages: Math.ceil(total / limit) })
}
