import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { churchMemberView } from '@/lib/church/member-view'
import { canAdminister } from '@/lib/church/membership'
import { ChurchRoster } from '@/components/church/ChurchRoster'
import { SermonManager, type SermonRow } from '@/components/church/SermonManager'

export const metadata = { title: 'Church | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * The church portal.
 *
 * Gated here rather than in src/middleware.ts, deliberately: church
 * administrators are not a global Role, they are users holding an ADMIN
 * membership. Every other portal in this codebase is gated by the role
 * hierarchy in middleware, and this one cannot be.
 */
export default async function ChurchDashboardPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) redirect('/auth/c/login?callbackUrl=/church/dashboard')

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const membership = user
    ? await prisma.churchMembership.findFirst({
        where: { userId: user.id, status: 'ACTIVE' },
        select: { churchId: true, role: true, church: { select: { name: true } } },
      })
    : null

  if (!membership || !canAdminister(membership.role)) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <h1 className="font-serif text-2xl">Church</h1>
        <p className="mt-3 text-sm text-slate-600">
          You do not administer a church on MyVow. If your church uses MyVow and you should
          have access, ask an existing administrator to invite you.
        </p>
      </div>
    )
  }

  const rows = await prisma.churchMembership.findMany({
    where: { churchId: membership.churchId, status: { in: ['INVITED', 'ACTIVE'] } },
    orderBy: [{ status: 'asc' }, { invitedAt: 'desc' }],
    select: {
      id: true,
      role: true,
      status: true,
      acceptedAt: true,
      user: { select: { firstName: true, lastName: true } },
    },
  })

  const members = rows.map((row) => ({
    id: row.id,
    ...churchMemberView({
      memberName:
        [row.user.firstName, row.user.lastName].filter(Boolean).join(' ').trim() || 'Member',
      role: row.role,
      status: row.status,
      joinedAt: row.acceptedAt,
    }),
  })) as {
    id: string
    memberName: string
    role: 'MEMBER' | 'LEADER' | 'ADMIN'
    status: 'INVITED' | 'ACTIVE' | 'REMOVED'
    joinedAt: string | null
  }[]

  const sermonRows = await prisma.sermon.findMany({
    where: { churchId: membership.churchId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: {
      id: true,
      title: true,
      preacher: true,
      preachedOn: true,
      sourceType: true,
      status: true,
      takedownAt: true,
      createdAt: true,
      lastError: true,
    },
  })

  const initialSermons: SermonRow[] = sermonRows.map((s) => ({
    id: s.id,
    title: s.title,
    preacher: s.preacher,
    preachedOn: s.preachedOn ? s.preachedOn.toISOString() : null,
    sourceType: s.sourceType,
    status: s.status as 'PENDING' | 'READY' | 'FAILED',
    takedownAt: s.takedownAt ? s.takedownAt.toISOString() : null,
    createdAt: s.createdAt.toISOString(),
    lastError: s.lastError,
  }))

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="font-serif text-2xl">{membership.church.name}</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your congregation on MyVow. Manage congregational members and your isolated sermon teaching corpus.
        </p>
      </div>

      <Card className="border-slate-200 bg-slate-50">
        <CardContent className="pt-6">
          <p className="text-sm text-slate-700">
            MyVow does not show you what your members do here. Whether someone is using the
            assistant, journalling, or working with a counselor is between them, their
            counselor and God &mdash; not something this page will ever tell you.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Members</CardTitle>
        </CardHeader>
        <CardContent>
          <ChurchRoster churchId={membership.churchId} initial={members} />
        </CardContent>
      </Card>

      <div>
        <SermonManager churchId={membership.churchId} initialSermons={initialSermons} />
      </div>
    </div>
  )
}
