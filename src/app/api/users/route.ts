import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { userFromSession, isAdminRole } from '@/lib/security/session-user'
import { prisma } from '@/lib/prisma'
import { findUserIdByEmail } from '@/lib/identity'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Role from the database, not the session token: see src/lib/security/session-user.ts.
  const user = await userFromSession(session)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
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
  // isCoach and isAmbassador were written as `where.isCoach` / `where.isAmbassador`,
  // columns that never existed on User. Prisma rejected the query and
  // /admin/volunteers' own `.catch` swallowed it, so the list silently rendered
  // empty. A coach or an ambassador is a role, so filter on the role enum.
  // The flags write the same `where.role` key as the explicit `role` param, so
  // an explicit role wins: otherwise `?role=STAFF&isAmbassador=true` would be
  // answered for VOLUNTEER, a filter the caller never asked for. Both flags at
  // once can match nobody (one role per user), which `in: []` says directly
  // instead of letting the second flag overwrite the first.
  if (!role) {
    const flagRoles = [isCoach === 'true' && 'COACH', isAmbassador === 'true' && 'VOLUNTEER'].filter(Boolean)
    if (flagRoles.length === 1) where.role = flagRoles[0]
    else if (flagRoles.length > 1) where.role = { in: [] }
  }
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

  // Soft-deleted accounts are not listed. All four callers -- staff,
  // volunteers, coaches and users -- already tried to drop them client-side
  // with `users.filter(u => !u.deletedAt)`, but `deletedAt` was never in the
  // select below, so every one of those filters was a no-op and deleted
  // accounts listed as if active.
  //
  // Fixed here rather than by adding the column to the select, because `skip`,
  // `take` and `count` all run against this `where`: filtering after the query
  // would return short pages and a total that counts rows the caller cannot
  // see. The client-side filters are now redundant but harmless.
  where.deletedAt = null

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
