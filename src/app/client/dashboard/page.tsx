import Link from 'next/link'
import {
  ShieldCheck,
  ArrowRight,
  Sparkles,
  BookMarked,
  Flame,
  FileText,
  Crown,
} from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { requireUser } from '@/lib/session'
import { CoachingDashboardCard } from '@/components/coach/CoachingDashboardCard'
import { AlertsStrip } from '@/components/notifications/AlertsStrip'
import { loadAlerts } from '@/lib/notifications/alerts'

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

  // streaks, journal_entries and covenant_subscriptions are Phase-1 RLS
  // tables (Slice 7); read them through the restricted app role, scoped to
  // this user's own dashboard.
  const [submissions, [streak, journalCount, subscription], volunteer] = await Promise.all([
    prisma.blogPost.findMany({
      where: { authorId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, title: true, status: true, createdAt: true },
    }),
    withRls(user.id, user.role, (tx) =>
      Promise.all([
        tx.streak.findUnique({ where: { userId: user.id } }),
        tx.journalEntry.count({ where: { userId: user.id } }),
        tx.covenantSubscription.findUnique({ where: { userId: user.id } }),
      ])
    ),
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

  const stats = [
    { name: 'Journal entries', value: String(journalCount), icon: BookMarked },
    { name: 'Current streak', value: String(streak?.currentDays ?? 0), icon: Flame },
    { name: 'Submissions', value: String(submissions.length), icon: FileText },
    { name: 'Plan', value: plan, icon: ShieldCheck },
  ]

  const shortcuts = [
    { label: 'Talk to ChatRestore', href: '/client/dashboard/chatrestore' },
    { label: 'Write in your journal', href: '/client/dashboard/journal' },
    { label: 'Visit the community', href: '/client/dashboard/community' },
    { label: 'Share your testimony', href: '/client/dashboard/testimonials' },
  ]

  const alerts = await loadAlerts(user.id)

  return (
    <div className="space-y-6">
      <AlertsStrip alerts={alerts} centerHref="/client/dashboard/notifications" />
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user.firstName}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Your plan, your writing, and where you left off.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 bg-mv-mist border border-mv-rose/30 px-4 py-2 rounded-xl shadow-sm">
            <Sparkles className="w-5 h-5 text-mv-rose-ink" />
            <span className="font-bold text-plum-950 tracking-wide text-sm">{plan} PLAN</span>
          </div>
          {plan !== 'MIRACLE' && (
            <Link
              href="/client/dashboard/upgrade"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 to-amber-500 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:brightness-110"
            >
              <Crown className="w-4 h-4" />
              {plan === 'FREE' ? 'Upgrade now' : 'Upgrade to Miracle'}
            </Link>
          )}
        </div>
      </div>

      <CoachingDashboardCard userId={user.id} />

      {plan === 'FREE' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-plum-950 to-plum-800 p-6 text-white shadow-lg">
          <div>
            <p className="text-lg font-bold">Get more from your restoration journey</p>
            <p className="mt-1 text-sm text-white/80">
              Upgrade for more ChatRestore time, guided learning paths, groups and AI tools.
            </p>
          </div>
          <Link
            href="/client/dashboard/upgrade"
            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-rose-600 shadow hover:bg-rose-50"
          >
            <Crown className="w-4 h-4" />
            See plans
          </Link>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <div key={stat.name} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div className="w-10 h-10 rounded-lg bg-plum-50 flex items-center justify-center">
              <stat.icon className="w-5 h-5 text-plum-800" />
            </div>
            <div className="mt-4">
              <p className="text-sm font-medium text-slate-500">{stat.name}</p>
              <h3 className="text-2xl font-bold text-slate-900 mt-1">{stat.value}</h3>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Pick up where you left off */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-100 bg-slate-50/50">
            <h2 className="font-bold text-slate-900">Pick up where you left off</h2>
          </div>
          <div className="p-5 grid sm:grid-cols-2 gap-3">
            {shortcuts.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center justify-between p-4 border border-slate-200 rounded-xl hover:border-mv-rose hover:bg-mv-mist/60 transition-all group"
              >
                <span className="text-sm font-medium text-slate-700 group-hover:text-mv-plum">
                  {item.label}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-mv-rose-ink" />
              </Link>
            ))}
          </div>
        </div>

        {/* Right column: hero + roles */}
        <div className="space-y-6">
          <div className="mv-gradient-purple rounded-xl p-6 text-white shadow-md relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-20">
              <Sparkles className="w-24 h-24" />
            </div>
            <h3 className="font-bold text-lg mb-2 relative z-10">ChatRestore</h3>
            <p className="text-white/75 text-sm mb-4 max-w-[220px] relative z-10">
              A private space to talk things through, guided by scripture and your own words.
            </p>
            <Link
              href="/client/dashboard/chatrestore"
              className="inline-block bg-white text-plum-900 font-bold px-4 py-2 rounded-lg text-sm hover:bg-mv-mist transition-colors relative z-10"
            >
              Open ChatRestore &rarr;
            </Link>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 mb-4">My roles</h3>
            <div className="space-y-3">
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
            </div>
          </div>
        </div>
      </div>

      {/* Submissions */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100 bg-slate-50/50">
          <h2 className="font-bold text-slate-900">My submissions</h2>
        </div>
        {submissions.length === 0 ? (
          <p className="text-sm text-slate-500 py-10 text-center">
            You have not submitted any content yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-100">
                <tr>
                  <th className="px-5 py-3 font-medium text-slate-500">Title</th>
                  <th className="px-5 py-3 font-medium text-slate-500">Status</th>
                  <th className="px-5 py-3 font-medium text-slate-500">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {submissions.map((sub) => (
                  <tr key={sub.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 font-medium text-slate-900">{sub.title}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`px-2 py-1 rounded-md text-xs font-bold ${
                          STATUS_STYLE[sub.status] ?? 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {sub.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-slate-500">{relativeTime(sub.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
