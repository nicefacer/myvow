import Link from 'next/link'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ShieldCheck, ArrowRight, Sparkles, BookMarked, Flame } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'

export const dynamic = 'force-dynamic'

const STATUS_STYLE: Record<string, string> = {
  PUBLISHED: 'bg-emerald-100 text-emerald-700',
  DRAFT: 'bg-slate-200 text-slate-600',
  PENDING_APPROVAL: 'bg-rose-100 text-plum-900',
  ARCHIVED: 'bg-slate-200 text-slate-500',
}

function relativeTime(date: Date): string {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

export default async function ClientDashboardOverview() {
  const user = await requireUser('/auth/c/login')

  const [submissions, streak, journalCount, subscription, volunteer] = await Promise.all([
    prisma.blogPost.findMany({
      where: { authorId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, title: true, status: true, createdAt: true },
    }),
    prisma.streak.findUnique({ where: { userId: user.id } }),
    prisma.journalEntry.count({ where: { userId: user.id } }),
    prisma.covenantSubscription.findUnique({ where: { userId: user.id } }),
    prisma.volunteer.findUnique({ where: { userId: user.id } }),
  ])

  const roles = [
    { name: 'Member', active: true, note: null as string | null },
    {
      name: 'Coach',
      active: user.role === 'COACH',
      note: user.role === 'COACH' ? null : 'Not applied',
    },
    {
      name: 'Ambassador',
      active: user.role === 'VOLUNTEER' || Boolean(volunteer),
      note: volunteer ? null : 'Not applied',
    },
  ]

  const plan = subscription?.tier ?? 'FREE'

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user.firstName}
          </h1>
          <p className="text-slate-500">Your plan, your writing, and where you left off.</p>
        </div>

        <div className="flex items-center gap-2 bg-mv-mist border border-mv-rose/30 px-4 py-2 rounded-xl shadow-sm">
          <Sparkles className="w-5 h-5 text-mv-rose" />
          <span className="font-bold text-plum-950 tracking-wide text-sm">{plan} PLAN</span>
        </div>
      </div>

      {/* Snapshot */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
        <Card className="rounded-2xl shadow-sm border-slate-200/60">
          <CardContent className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Journal entries</p>
              <p className="text-3xl font-bold text-slate-900 mt-2">{journalCount}</p>
            </div>
            <span className="w-12 h-12 bg-mv-mist rounded-2xl flex items-center justify-center">
              <BookMarked className="w-6 h-6 text-mv-plum" />
            </span>
          </CardContent>
        </Card>

        <Card className="rounded-2xl shadow-sm border-slate-200/60">
          <CardContent className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Current streak</p>
              <p className="text-3xl font-bold text-slate-900 mt-2">
                {streak?.currentDays ?? 0}
              </p>
            </div>
            <span className="w-12 h-12 bg-rose-100 rounded-2xl flex items-center justify-center">
              <Flame className="w-6 h-6 text-plum-800" />
            </span>
          </CardContent>
        </Card>

        <Card className="rounded-2xl shadow-sm border-slate-200/60">
          <CardContent className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Submissions</p>
              <p className="text-3xl font-bold text-slate-900 mt-2">{submissions.length}</p>
            </div>
            <span className="w-12 h-12 bg-emerald-100 rounded-2xl flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-emerald-600" />
            </span>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Continue where you left off */}
        <Card className="md:col-span-2 rounded-2xl shadow-sm border-slate-200/60">
          <CardHeader>
            <CardTitle className="text-lg text-slate-800">Pick up where you left off</CardTitle>
          </CardHeader>
          <CardContent className="grid sm:grid-cols-2 gap-3">
            {[
              { label: 'Talk to ChatRestore', href: '/client/dashboard/chatrestore' },
              { label: 'Write in your journal', href: '/client/dashboard/journal' },
              { label: 'Visit the community', href: '/client/dashboard/community' },
              { label: 'View your 7-day plan', href: '/chatrestore/plan' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center justify-between p-4 border border-slate-200 rounded-xl hover:border-mv-rose hover:bg-mv-mist/60 transition-all group"
              >
                <span className="text-sm font-medium text-slate-700 group-hover:text-mv-plum">
                  {item.label}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-mv-rose" />
              </Link>
            ))}
          </CardContent>
        </Card>

        {/* Roles */}
        <Card className="rounded-2xl shadow-sm border-slate-200/60">
          <CardHeader>
            <CardTitle>My roles</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {roles.map((role) => (
              <div
                key={role.name}
                className="flex items-center justify-between p-3 rounded-lg border border-slate-200 bg-slate-50"
              >
                <span className="font-medium text-slate-700">{role.name}</span>
                {role.active ? (
                  <span className="text-xs font-bold bg-emerald-100 text-emerald-700 px-2 py-1 rounded">
                    ACTIVE
                  </span>
                ) : (
                  <Link
                    href={role.name === 'Ambassador' ? '/ambassador' : '/coach'}
                    className="text-xs font-bold text-plum-800 hover:underline"
                  >
                    Apply now
                  </Link>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Submissions */}
      <Card className="rounded-2xl shadow-sm border-slate-200/60">
        <CardHeader>
          <CardTitle className="text-lg text-slate-800">My submissions</CardTitle>
        </CardHeader>
        <CardContent>
          {submissions.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              You have not submitted any content yet.
            </p>
          ) : (
            <div className="rounded-md border overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b">
                  <tr>
                    <th className="px-4 py-3 font-medium text-slate-500">Title</th>
                    <th className="px-4 py-3 font-medium text-slate-500">Status</th>
                    <th className="px-4 py-3 font-medium text-slate-500">Submitted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {submissions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-medium text-slate-900">{sub.title}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-1 rounded-md text-xs font-bold ${
                            STATUS_STYLE[sub.status] ?? 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {sub.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{relativeTime(sub.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
