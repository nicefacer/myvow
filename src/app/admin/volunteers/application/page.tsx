import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Users } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { format } from 'date-fns'
import { RevealMemberIdentity } from '@/components/identity/RevealMemberIdentity'
import { REASON_MIN_LENGTH } from '@/lib/identity-reveal'

export const metadata = {
  title: 'Ambassador Applications | MyVow',
}

export const dynamic = 'force-dynamic'

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-800',
  INACTIVE: 'bg-slate-200 text-slate-600',
  SUSPENDED: 'bg-red-100 text-red-800',
  GRADUATED: 'bg-blue-100 text-blue-800',
}

const CHECK_STYLE: Record<string, string> = {
  NOT_REQUIRED: 'bg-slate-200 text-slate-600',
  PENDING: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-emerald-100 text-emerald-800',
  DECLINED: 'bg-red-100 text-red-800',
  EXPIRED: 'bg-slate-200 text-slate-600',
}

export default async function AmbassadorApplicationsPage() {
  const [applications, awaitingChecks, activeCount, clearedChecks] = await Promise.all([
    prisma.volunteer.findMany({
      orderBy: { joinedDate: 'desc' },
      take: 50,
      include: {
        // Name and email revealed on demand and recorded, never joined.
        user: { select: { id: true } },
      },
    }),
    prisma.volunteer.count({ where: { backgroundCheckStatus: 'PENDING' } }),
    prisma.volunteer.count({ where: { status: 'ACTIVE' } }),
    prisma.volunteer.count({ where: { backgroundCheckStatus: 'APPROVED' } }),
  ])

  const stats = [
    { label: 'Awaiting background check', value: awaitingChecks },
    { label: 'Checks cleared', value: clearedChecks },
    { label: 'Active', value: activeCount },
    { label: 'Total records', value: applications.length },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Ambassador Applications</h1>
        <p className="text-gray-500 text-sm">
          Volunteer and ambassador records, with their background-check status.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{stat.label}</CardTitle>
              <Users className="w-4 h-4 text-gray-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stat.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Applications</CardTitle>
        </CardHeader>
        <CardContent>
          {applications.length === 0 ? (
            <p className="text-sm text-gray-400 py-12 text-center">
              No ambassador applications yet.
            </p>
          ) : (
            <div className="divide-y">
              {applications.map((application) => (
                <div
                  key={application.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-start gap-4"
                >
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-gray-900">
                      {application.user ? 'Ambassador' : 'Unlinked volunteer record'}
                    </p>
                    {application.user && (
                      <div className="mt-1">
                        <RevealMemberIdentity
                          userId={application.user.id}
                          surface="volunteers"
                          reasonMinLength={REASON_MIN_LENGTH}
                        />
                      </div>
                    )}

                    {application.interests && (
                      <p className="text-sm text-gray-600 mt-2 max-w-2xl">
                        {application.interests}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 mt-2">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded ${
                          STATUS_STYLE[application.status] ?? 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {application.status}
                      </span>
                      <Badge variant="outline" className="text-xs">
                        Check:{' '}
                        <span
                          className={`ml-1 px-1.5 rounded ${
                            CHECK_STYLE[application.backgroundCheckStatus] ?? ''
                          }`}
                        >
                          {application.backgroundCheckStatus}
                        </span>
                      </Badge>
                      <span className="text-xs text-gray-400">
                        Joined {format(application.joinedDate, 'd MMM yyyy')}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-xs text-gray-500">Hours logged</p>
                    <p className="text-lg font-bold text-gray-900">{application.hoursLogged}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
