import React from 'react'
import type { Metadata } from 'next'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { redirect } from 'next/navigation'
import { Activity, ShieldCheck, Gauge } from 'lucide-react'
import { format, formatDistanceToNow } from 'date-fns'
import {
  PASTORAL_CASELOAD_GUIDELINE,
  PASTORAL_SUPPLY_ROLES,
  caseloadStanding,
  summarizeSupply,
} from '@/lib/pastoral-supply'

export const metadata: Metadata = {
  title: 'Pastoral Coach Supply | Admin',
  description:
    'Approved pastoral coaches and their active caseloads. Records no presence or availability.',
}

export const dynamic = 'force-dynamic'

/**
 * The supply side of pastoral triage. The demand side is the staff review
 * queue at /staff/dashboard/reviews.
 *
 * Every figure here is a count of rows that exist. Nothing claims a pastor is
 * online or ready, because nothing in the schema records that; see
 * src/lib/pastoral-supply.ts for why the distinction matters.
 */
export default async function OnDemandPastorsPage() {
  // The admin portal's own login, matching the /admin entry in middleware.
  const user = await requireUser('/auth/d/login')
  if (!PASTORAL_SUPPLY_ROLES.includes(user.role)) {
    redirect('/unauthorized')
  }

  // An explicit select rather than include: the sessions relation is the
  // clinical lane and carries each member's subjectId, so it is only ever
  // counted here, never loaded. The pastor's own login contributes one
  // timestamp and nothing else.
  const counselors = await prisma.counselor.findMany({
    where: {
      providerType: 'PASTORAL_COACH',
      isApproved: true,
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      emailAddress: true,
      approvedAt: true,
      createdAt: true,
      userId: true,
      user: { select: { loginVerifiedAt: true } },
      pastoralExtension: { select: { ordinationBodyName: true } },
      _count: {
        select: { sessions: { where: { status: 'ACTIVE' } } },
      },
    },
    orderBy: {
      createdAt: 'desc',
    },
  })

  const summary = summarizeSupply(counselors.map((c) => c._count.sessions))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Pastoral Coach Supply</h1>
        <p className="mt-1 text-slate-500">
          Approved pastoral coaches and the caseloads they already carry -- the supply side of the
          staff review queue.
        </p>
        <p data-testid="presence-disclaimer" className="mt-2 text-sm text-slate-600">
          MyVow does not record whether a pastor is online or available. Nothing on this page says
          a pastor can take a case right now; confirm with the pastor directly before pointing
          anyone in crisis toward them.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Below Caseload Guideline</CardTitle>
            <Gauge className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{summary.belowGuideline}</div>
            <p className="text-xs text-slate-500">
              Fewer than {PASTORAL_CASELOAD_GUIDELINE} active sessions
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active Sessions</CardTitle>
            <Activity className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{summary.activeSessions}</div>
            <p className="text-xs text-slate-500">Counseling sessions in ACTIVE status</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Approved Coaches</CardTitle>
            <ShieldCheck className="h-4 w-4 text-plum-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{summary.approvedCoaches}</div>
            <p className="text-xs text-slate-500">Vetted pastoral coaches</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Approved Pastoral Coaches</CardTitle>
          <CardDescription data-testid="presence-disclaimer">
            The caseload guideline of {PASTORAL_CASELOAD_GUIDELINE} active sessions is a platform
            rule of thumb, not the pastor&apos;s stated availability; no pastor has told MyVow their
            capacity. The last verified sign-in is when the pastor last completed a verification check
            (a code, or a recognised device) on MyVow -- a past event, not a sign that they are
            signed in now.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Pastoral coach</th>
                  <th className="px-4 py-3 font-medium">Caseload</th>
                  <th className="px-4 py-3 font-medium">Active sessions</th>
                  <th className="px-4 py-3 font-medium">Last verified sign-in</th>
                  <th className="px-4 py-3 font-medium">Ordination</th>
                  <th className="px-4 py-3 font-medium">Approved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {counselors.map((counselor) => {
                  const standing = caseloadStanding(counselor._count.sessions)
                  const lastCheck = counselor.user?.loginVerifiedAt ?? null
                  return (
                    <tr
                      key={counselor.id}
                      data-testid="pastoral-coach-row"
                      className="bg-white hover:bg-slate-50 transition-colors"
                    >
                      <td className="whitespace-nowrap px-4 py-4">
                        <div className="font-medium text-slate-900">
                          {counselor.firstName} {counselor.lastName}
                        </div>
                        <div className="text-xs text-slate-500">{counselor.emailAddress}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4">
                        {standing.atOrAboveGuideline ? (
                          <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">
                            At or above guideline
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                            {standing.headroom} below guideline
                          </Badge>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 font-mono text-slate-700">
                        {standing.activeSessions} / {PASTORAL_CASELOAD_GUIDELINE}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600 text-xs">
                        {/*
                          Three different facts, kept apart. A counselor can be
                          registered with no login at all, and a password reset
                          clears the timestamp, so "none" is not the same as
                          "long ago".
                        */}
                        {counselor.userId === null ? (
                          'No platform login'
                        ) : lastCheck ? (
                          <span title={format(lastCheck, 'PPpp')}>
                            {formatDistanceToNow(lastCheck, { addSuffix: true })}
                          </span>
                        ) : (
                          'Not recorded'
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {counselor.pastoralExtension?.ordinationBodyName || 'Not on file'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-500 text-xs">
                        {counselor.approvedAt
                          ? format(counselor.approvedAt, 'PP')
                          : 'Date not recorded'}
                      </td>
                    </tr>
                  )
                })}
                {counselors.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No pastoral coaches have been approved yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
