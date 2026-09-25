import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { format } from 'date-fns'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'Church Briefing Requests | Admin',
  description: 'Requests sent from the public /church page, newest first.',
}

export const dynamic = 'force-dynamic'

/** Same audience as the /admin tree in middleware; checked again here. */
const ALLOWED_ROLES: readonly string[] = ['ADMIN', 'SUPER_ADMIN']

/** Enough to work a queue; older requests are still in the table. */
const PAGE_SIZE = 200

/**
 * Where a church leader's briefing request is read.
 *
 * The /church form stores requests and emails nobody (see
 * src/lib/church/briefing-request.ts), so without this page a stored request
 * would be as invisible as the unsent ones it replaced. Read-only: replying
 * happens from the admin's own mailbox, and nothing here claims a request has
 * been answered, because nothing records that.
 */
export default async function ChurchBriefingsPage() {
  const user = await requireUser('/auth/d/login')
  if (!ALLOWED_ROLES.includes(user.role)) redirect('/unauthorized')

  const [requests, total] = await Promise.all([
    prisma.churchBriefingRequest.findMany({
      orderBy: { createdAt: 'desc' },
      take: PAGE_SIZE,
      select: {
        id: true,
        leaderName: true,
        email: true,
        churchName: true,
        weeklyAttendance: true,
        privacyNoticeVersion: true,
        createdAt: true,
      },
    }),
    prisma.churchBriefingRequest.count(),
  ])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Church Briefing Requests</h1>
        <p className="mt-1 text-slate-500">
          Sent from the public /church page. No confirmation email is sent to the person, and
          nobody is notified automatically: reply from your own mailbox.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Requests</CardTitle>
          <CardDescription>
            {total === 0
              ? 'No requests yet.'
              : total > requests.length
                ? `Showing the newest ${requests.length} of ${total}.`
                : `${total} in total.`}{' '}
            Use these details only to reply and arrange a briefing; that is what the person was told
            at collection.
          </CardDescription>
        </CardHeader>
        {requests.length > 0 && (
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Received</th>
                    <th className="px-4 py-3 font-medium">Leader</th>
                    <th className="px-4 py-3 font-medium">Email</th>
                    <th className="px-4 py-3 font-medium">Church</th>
                    <th className="px-4 py-3 font-medium">Weekly attendance</th>
                    <th className="px-4 py-3 font-medium">Notice shown</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {requests.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 whitespace-nowrap">{format(r.createdAt, 'yyyy-MM-dd HH:mm')}</td>
                      <td className="px-4 py-3">{r.leaderName}</td>
                      <td className="px-4 py-3">
                        <a href={`mailto:${r.email}`} className="text-plum-800 underline">
                          {r.email}
                        </a>
                      </td>
                      <td className="px-4 py-3">{r.churchName ?? 'Not given'}</td>
                      <td className="px-4 py-3">{r.weeklyAttendance.toLocaleString('en-US')}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{r.privacyNoticeVersion}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  )
}
