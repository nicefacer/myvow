import type { Metadata } from 'next'
import Link from 'next/link'
import { Users, CalendarDays, ClipboardList, Sparkles, ArrowUpRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'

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

  const stats = [
    { label: 'Beneficiaries', value: beneficiaries, icon: Users, href: '/admin/beneficiaries', note: null },
    { label: 'Upcoming events', value: upcomingEvents, icon: CalendarDays, href: '/admin/events', note: null },
    {
      label: 'Cases awaiting review',
      value: openReviews,
      icon: ClipboardList,
      href: '/staff/dashboard/reviews',
      // Said in words, not in colour alone, for the reason the queue itself
      // marks a breached row in words: a tile whose only signal is that it
      // turned red says nothing to a colour-blind reader or in a screenshot.
      note: overdueReviews > 0 ? `${overdueReviews} past their deadline` : 'None past deadline',
    },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">
          Welcome back, {user.firstName}
        </h1>
        <p className="text-slate-500 mt-1">Your caseload and the work waiting on you today.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        {stats.map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className="rounded-2xl border border-slate-200 bg-white p-6 hover:border-mv-rose/40 hover:shadow-sm transition-all group"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm font-medium text-slate-500">{stat.label}</p>
                <p className="text-3xl font-bold text-slate-900 mt-2">{stat.value}</p>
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
              <span className="w-11 h-11 rounded-xl bg-mv-mist flex items-center justify-center group-hover:scale-105 transition-transform">
                <stat.icon className="w-5 h-5 text-mv-plum" />
              </span>
            </div>
          </Link>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <div className="flex items-start gap-4">
          <span className="w-11 h-11 shrink-0 rounded-xl bg-mv-plum flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-mv-rose" />
          </span>
          <div className="flex-1">
            <h2 className="font-semibold text-lg text-mv-plum">ChatRestore escalations</h2>
            <p className="text-sm text-slate-500 mt-1 leading-relaxed">
              Cases the model hands off arrive with the full structured record (situation summary,
              risk level, and the reason for escalation) so you never start cold.
            </p>
            <Link
              href="/staff/dashboard/reviews"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-mv-plum hover:text-mv-rose transition mt-3"
            >
              Open the review queue
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
