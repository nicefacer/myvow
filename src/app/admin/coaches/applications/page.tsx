import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { AlertTriangle, GraduationCap } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { format } from 'date-fns'

export const metadata = {
  title: 'Coach Applications | MyVow',
}

export const dynamic = 'force-dynamic'

export default async function CoachApplicationsPage() {
  const [coaches, unverified, coachProfiles] = await Promise.all([
    prisma.user.findMany({
      where: { role: 'COACH' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        isActive: true,
        emailVerified: true,
        createdAt: true,
      },
    }),
    prisma.user.count({ where: { role: 'COACH', emailVerified: null } }),
    prisma.coachUser.count(),
  ])

  const stats = [
    { label: 'Coach accounts', value: coaches.length },
    { label: 'Email unverified', value: unverified },
    { label: 'Coach profiles', value: coachProfiles },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <GraduationCap className="h-6 w-6" /> Coach Applications
        </h1>
        <p className="text-gray-500 text-sm mt-1">
          Accounts holding the COACH role, and their verification status.
        </p>
      </div>

      {/* Honest statement of the gap rather than invented rows. */}
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <p className="text-sm text-amber-900 leading-relaxed">
          <strong>Application intake is not built yet.</strong> There is no model storing coach
          applications, and <code className="text-xs">/coach/apply</code> does not submit anywhere.
          The table below therefore lists accounts that already hold the COACH role. Ask for the
          application pipeline and it can be added.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{stat.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stat.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Coach accounts</CardTitle>
        </CardHeader>
        <CardContent>
          {coaches.length === 0 ? (
            <p className="text-sm text-gray-400 py-12 text-center">
              No accounts hold the COACH role yet.
            </p>
          ) : (
            <div className="divide-y">
              {coaches.map((coach) => (
                <div
                  key={coach.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-gray-900">
                      {coach.firstName} {coach.lastName}
                    </p>
                    <p className="text-xs text-gray-500">{coach.email}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-xs">
                      {coach.isActive ? 'Active' : 'Disabled'}
                    </Badge>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded ${
                        coach.emailVerified
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {coach.emailVerified ? 'Verified' : 'Unverified'}
                    </span>
                    <span className="text-xs text-gray-400">
                      Joined {format(coach.createdAt, 'd MMM yyyy')}
                    </span>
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
