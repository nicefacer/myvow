import type { Metadata } from 'next'
import Link from 'next/link'
import { Users, CalendarDays, ClipboardList, Sparkles, ArrowUpRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { AlertsStrip } from '@/components/notifications/AlertsStrip'
import { loadAlerts } from '@/lib/notifications/alerts'
import { canOpenAdminPage } from '@/lib/admin-pages/access'

export const metadata: Metadata = {
  title: 'Staff Dashboard | MyVow',
}

export const dynamic = 'force-dynamic'

export default async function StaffDashboardPage() {
  const user = await requireUser('/auth/s/login')

  // One clock for both queries below, so the tile cannot count an event as
  // upcoming and a review as overdue against two different "now"s.
  const now = new Date()

  const [beneficiaries, upcomingEvents, openReviews, overdueReviews] = await Promise.all([
    prisma.beneficiary.count(),
    prisma.event.count({ where: { startDate: { gte: now } } }),
    /*
     * PENDING plus the claims that have gone past their deadline.
     *
     * This counted PENDING alone, which silently undercounts every abandoned
     * claim: a reviewer takes a case, leaves, and the case drops out of the one
     * number a staff member glances at while the member goes on waiting. For the
     * URGENT tier, whose SLA is measured in minutes, that is the difference
     * between a queue that looks clear and a queue that is not being worked.
     *
     * A claimed case that is still within its SLA is deliberately not counted.
     * Somebody has it and has time to answer it, so putting it here would say
     * work is waiting on the team when it is waiting on one named person -- and
     * a tile that never reads zero is a tile nobody reads at all. The release
     * route is what turns an overdue claim back into work anyone can pick up.
     */
    prisma.humanReview.count({
      where: {
        OR: [{ status: 'PENDING' }, { status: 'CLAIMED', dueAt: { lt: now } }],
      },
    }),
    /*
     * How much of that work is already late, which the headline number cannot
     * say on its own.
     *
     * A queue of nine with nothing overdue is a normal morning; a queue of nine
     * where six have blown their SLA is a day somebody has to reorganise, and
     * for the URGENT tier the SLA is sixty minutes. One count cannot tell those
     * apart, and the tile is the only thing most staff look at.
     *
     * Both open states, not only CLAIMED: a PENDING case past its deadline is
     * the plainer failure of the two -- nobody has picked it up at all.
     */
    prisma.humanReview.count({
      where: { status: { in: ['PENDING', 'CLAIMED'] }, dueAt: { lt: now } },
    }),
  ])

  // These two tiles link into /admin, whose gate is a grant, not the STAFF role.
  // Linked unconditionally they sent every staff member without the page straight
  // to /unauthorized -- the same dead link the sidebar had. The number stays for
  // everyone, as it always was; only the link needs the page to be theirs.
  const [canOpenBeneficiaries, canOpenEvents] = await Promise.all([
    canOpenAdminPage(user, 'beneficiaries'),
    canOpenAdminPage(user, 'events'),
  ])

  const stats: Array<{
    label: string
    value: number
    icon: typeof Users
    href: string | null
    note: string | null
  }> = [
    {
      label: 'Beneficiaries',
      value: beneficiaries,
      icon: Users,
      href: canOpenBeneficiaries ? '/admin/beneficiaries' : null,
      note: null,
    },
    {
      label: 'Upcoming events',
      value: upcomingEvents,
      icon: CalendarDays,
      href: canOpenEvents ? '/admin/events' : null,
      note: null,
    },
    {
      label: 'Cases awaiting review',
      value: openReviews,
      icon: ClipboardList,
      href: '/admin/chatrestore-cases',
      // Said in words, not in colour alone, for the reason the queue itself
      // marks a breached row in words: a tile whose only signal is that it
      // turned red says nothing to a colour-blind reader or in a screenshot.
      note: overdueReviews > 0 ? `${overdueReviews} past their deadline` : 'None past deadline',
    },
  ]

  const alerts = await loadAlerts(user.id)

  return (
    <div className="space-y-6">
      <AlertsStrip alerts={alerts} centerHref="/staff/dashboard/notifications" />
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Welcome back, {user.firstName}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Your caseload and the work waiting on you today.
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {stats.map((stat) => {
          const tile = (
            <>
              <div className="flex items-start justify-between">
                <div className="w-10 h-10 rounded-lg bg-plum-50 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <stat.icon className="w-5 h-5 text-plum-800" />
                </div>
                {stat.href ? (
                  <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-mv-rose-ink transition-colors" />
                ) : null}
              </div>
              <div className="mt-4">
                <p className="text-sm font-medium text-slate-500">{stat.label}</p>
                <h3 className="text-2xl font-bold text-slate-900 mt-1">{stat.value}</h3>
                {stat.note ? (
                  <p
                    className={`text-xs mt-1 ${
                      overdueReviews > 0 ? 'font-bold text-red-700' : 'text-slate-500'
                    }`}
                  >
                    {stat.note}
                  </p>
                ) : null}
              </div>
            </>
          )
          return stat.href ? (
            <Link
              key={stat.label}
              href={stat.href}
              className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:border-mv-rose/40 hover:shadow-md transition-all group"
            >
              {tile}
            </Link>
          ) : (
            <div
              key={stat.label}
              className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm"
            >
              {tile}
            </div>
          )
        })}
      </div>

      {/* ChatRestore escalations hero */}
      <div className="mv-gradient-hero rounded-xl p-6 sm:p-7 text-white shadow-md relative overflow-hidden">
        <div className="absolute top-0 right-0 p-4 opacity-20">
          <Sparkles className="w-24 h-24" />
        </div>
        <div className="relative z-10 max-w-2xl">
          <h2 className="font-bold text-lg mb-2">ChatRestore escalations</h2>
          <p className="text-white/75 text-sm leading-relaxed mb-4">
            Cases the model hands off arrive with the full structured record (situation summary,
            risk level, and the reason for escalation) so you never start cold.
          </p>
          <Link
            href="/admin/chatrestore-cases"
            className="inline-flex items-center gap-1.5 bg-white text-plum-900 font-bold px-4 py-2 rounded-lg text-sm hover:bg-mv-mist transition-colors"
          >
            Open the review queue
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </div>
  )
}
