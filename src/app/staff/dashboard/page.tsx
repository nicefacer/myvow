import type { Metadata } from 'next'
import Link from 'next/link'
import { Users, CalendarDays, ClipboardList, Sparkles, ArrowUpRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'Staff Dashboard · MyVow',
}

export const dynamic = 'force-dynamic'

export default async function StaffDashboardPage() {
  const user = await requireUser('/auth/s/login')

  const [beneficiaries, upcomingEvents, openReviews] = await Promise.all([
    prisma.beneficiary.count(),
    prisma.event.count({ where: { startDate: { gte: new Date() } } }),
    prisma.humanReview.count({ where: { status: 'PENDING' } }),
  ])

  const stats = [
    { label: 'Beneficiaries', value: beneficiaries, icon: Users, href: '/admin/beneficiaries' },
    { label: 'Upcoming events', value: upcomingEvents, icon: CalendarDays, href: '/admin/events' },
    { label: 'Cases awaiting review', value: openReviews, icon: ClipboardList, href: '/admin/chatrestore-cases' },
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
              Cases the model hands off arrive with the full structured record — situation summary,
              risk level, and the reason for escalation — so you never start cold.
            </p>
            <Link
              href="/admin/chatrestore-cases"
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
