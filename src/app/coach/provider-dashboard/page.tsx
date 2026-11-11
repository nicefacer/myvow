import Link from 'next/link'
import { Users, Calendar, DollarSign, TrendingUp, Clock, Star } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { prismaElevated } from '@/lib/db-elevated'
import { withRls } from '@/lib/rls'
import { walletBalance } from '@/lib/wallet/wallet'
import { requireUser } from '@/lib/session'
import { formatCurrency } from '@/lib/utils'
import { RevealMemberIdentity } from '@/components/identity/RevealMemberIdentity'
import { GoLiveTestimonial } from '@/components/testimonials/GoLiveTestimonial'
import { AlertsStrip } from '@/components/notifications/AlertsStrip'
import { loadAlerts } from '@/lib/notifications/alerts'

export const dynamic = 'force-dynamic'

/**
 * The colour of a case's severity pill on the escalation list.
 *
 * Staff read this list top-down looking for the worst case on it, so every rung
 * of the scale gets its own colour and the absence of a grade gets a neutral
 * one. The comparison is lowercased because the column stores the assistant's
 * own spelling ("urgent", "high"); an uppercase grade written by some future
 * path must not silently fall through to the bottom of the scale.
 */
function riskPillClass(riskLevel: string | null): string {
  switch (riskLevel?.toLowerCase()) {
    case 'urgent':
      return 'bg-red-100 text-red-800'
    case 'high':
      return 'bg-orange-100 text-orange-800'
    case 'moderate':
      return 'bg-amber-100 text-amber-800'
    case 'low':
      return 'bg-slate-100 text-slate-700'
    default:
      return 'bg-slate-100 text-slate-500'
  }
}

export default async function ProviderDashboardPage() {
  const user = await requireUser('/auth/o/login')

  // The coach's own storefront profile, used to host a storefront testimonial
  // session (its recording becomes an unpublished CoachTestimonial for review).
  const coachProfile = await prisma.coachProfile.findUnique({
    where: { userId: user.id },
    select: { id: true },
  })

  const now = new Date()
  const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)

  const [
    wallet,
    activeClients,
    upcomingEvents,
    courseCount,
    escalations,
    topPrograms,
  ] = await Promise.all([
    // The coach's fiat wallet (owner decision 2026-10-14): the append-only
    // ledger their earnings land in, the same balance they withdraw from.
    walletBalance(user.id, now),
    // Cross-user aggregate (every active case, not just this coach's), so
    // this deliberately stays on the elevated client rather than withRls --
    // covenant_case_profiles has no "all active cases" policy branch, only
    // owner and the two escalation-scoped ones below.
    prismaElevated.covenantCaseProfile.count({ where: { status: 'ACTIVE' } }),
    prisma.event.findMany({
      where: { startDate: { gte: now, lte: weekAhead } },
      orderBy: { startDate: 'asc' },
      take: 5,
      select: {
        id: true,
        title: true,
        startDate: true,
        location: true,
        status: true,
        _count: { select: { registrations: true } },
      },
    }),
    prisma.program.count(),
    // Chat-assistant crisis escalations, which route to coaches. Member-
    // requested reviews (source SUPPORT) are HumanReviews and go to staff, so
    // they are excluded here.
    // covenant_case_profiles: matches the covenant_case_profiles_coach_chat_escalation
    // RLS policy exactly (role=COACH, escalationStatus=PENDING,
    // escalationSource=CHAT_ASSISTANT), so this reads through the restricted
    // app role rather than the elevated one.
    withRls(user.id, 'COACH', (tx) =>
      tx.covenantCaseProfile.findMany({
        where: {
          escalationStatus: 'PENDING',
          escalationSource: 'CHAT_ASSISTANT',
        },
        orderBy: { updatedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          crisisClassification: true,
          riskLevel: true,
          escalationReason: true,
          updatedAt: true,
          // Pseudonymous in the list -- naming the member for a crisis response is
          // an accountable, recorded reveal (POST /api/coach/escalation-reveal),
          // not a column that arrives with the queue. userId keys that reveal.
          userId: true,
        },
      })
    ),
    prisma.program.findMany({
      orderBy: { createdAt: 'desc' },
      take: 3,
      select: {
        id: true,
        name: true,
        _count: { select: { beneficiaries: true } },
      },
    }),
  ])

  const stats = [
    {
      name: 'Wallet Balance',
      value: formatCurrency(wallet.availableCents / 100),
      icon: DollarSign,
    },
    { name: 'Active Cases', value: String(activeClients), icon: Users },
    { name: 'Events This Week', value: String(upcomingEvents.length), icon: Calendar },
    { name: 'Programs', value: String(courseCount), icon: TrendingUp },
  ]

  const maxBeneficiaries = Math.max(1, ...topPrograms.map((p) => p._count.beneficiaries))

  const alerts = await loadAlerts(user.id)

  return (
    <div className="space-y-6">
      <AlertsStrip alerts={alerts} centerHref="/coach/provider-dashboard/notifications" />
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Welcome back, {user.firstName}</h1>
          <p className="text-sm text-slate-500 mt-1">
            Here is what is happening with your practice today.
          </p>
        </div>
        <Link
          href="/coach/provider-dashboard/courses"
          className="bg-plum-800 hover:bg-plum-900 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm"
        >
          + New Course
        </Link>
      </div>

      {/* Stats Grid */}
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
        {/* Upcoming events */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h2 className="font-bold text-slate-900">Upcoming This Week</h2>
              <Link
                href="/coach/provider-dashboard/schedule"
                className="text-sm text-plum-800 font-medium hover:text-plum-900"
              >
                View calendar
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {upcomingEvents.length === 0 ? (
                <p className="p-8 text-center text-slate-500 text-sm">
                  Nothing scheduled in the next seven days.
                </p>
              ) : (
                upcomingEvents.map((event) => (
                  <div
                    key={event.id}
                    className="p-5 flex items-center justify-between hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-full bg-plum-100 flex items-center justify-center text-plum-800">
                        <Users className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900">{event.title}</h3>
                        <div className="flex items-center gap-3 text-xs text-slate-500 mt-1">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {new Date(event.startDate).toLocaleString()}
                          </span>
                          {event.location && <span>{event.location}</span>}
                        </div>
                      </div>
                    </div>
                    <span className="text-sm font-medium text-plum-800 bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-100">
                      {event._count.registrations} registered
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-6">
          <div className="mv-gradient-hero rounded-xl p-6 text-white shadow-md relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-20">
              <Star className="w-24 h-24" />
            </div>
            <h3 className="font-bold text-lg mb-2 relative z-10">ChatRestore</h3>
            <p className="text-white/75 text-sm mb-4 max-w-[220px] relative z-10">
              Draft coaching materials, analyse session notes, and prepare exercises with the model.
            </p>
            <Link
              href="/coach/provider-dashboard/ai"
              className="inline-block bg-white text-plum-900 font-bold px-4 py-2 rounded-lg text-sm hover:bg-mv-mist transition-colors relative z-10"
            >
              Open ChatRestore &rarr;
            </Link>
          </div>

          {coachProfile && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <h3 className="font-bold text-slate-900 mb-1 flex items-center gap-2">
                <Star className="w-4 h-4 text-mv-rose-ink" /> Live testimonial
              </h3>
              <p className="text-sm text-slate-500 mb-4">
                Go live to capture a client testimony for your storefront. Opt in to record and it
                becomes a testimonial on your profile after you review it.
              </p>
              <GoLiveTestimonial coachProfileId={coachProfile.id} />
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 mb-4">Programs by reach</h3>
            {topPrograms.length === 0 ? (
              <p className="text-sm text-slate-500">No programs yet.</p>
            ) : (
              <div className="space-y-4">
                {topPrograms.map((program) => (
                  <div key={program.id}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-medium text-slate-700">{program.name}</span>
                      <span className="text-slate-500">
                        {program._count.beneficiaries} enrolled
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2">
                      <div
                        className="bg-plum-800 h-2 rounded-full"
                        style={{
                          width: `${Math.round((program._count.beneficiaries / maxBeneficiaries) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Escalations */}
      <div className="mt-8 bg-white rounded-xl border border-rose-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-rose-100 flex justify-between items-center bg-rose-50/50">
          <h2 className="font-bold text-rose-900 flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
            ChatRestore Escalations
          </h2>
          <span className="text-sm text-rose-600 font-medium">
            {escalations.length} case{escalations.length === 1 ? '' : 's'} require review
          </span>
        </div>
        <div className="divide-y divide-slate-100">
          {escalations.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              No high-risk cases require review.
            </div>
          ) : (
            escalations.map((escalation) => (
              <div
                key={escalation.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
              >
                <div>
                  <h3 className="font-bold text-slate-900">
                    Escalated member
                  </h3>
                  <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                    {escalation.crisisClassification ??
                      escalation.escalationReason ??
                      'Escalated for human review'}
                  </p>
                  <div className="mt-2">
                    <RevealMemberIdentity
                      userId={escalation.userId}
                      surface="escalation"
                      endpoint="/api/coach/escalation-reveal"
                      label="Reveal to respond"
                    />
                  </div>
                  <div className="flex items-center gap-3 text-xs mt-2">
                    {/* The grade this case was last given, now that
                        chat/route.ts persists it. Until it did, "riskLevel"
                        was null on every row: this pill read "REVIEW" for
                        everything and the two-way ternary sent every case down
                        the orange branch, so a dashboard whose whole purpose is
                        escalated cases was structurally incapable of showing a
                        red one. A row with no grade at all is a case profile
                        flagged for escalation that the assistant never graded,
                        which is a different thing from a mild one and is not
                        dressed up as a severity. */}
                    <span className={`px-2 py-0.5 rounded-full font-medium ${riskPillClass(escalation.riskLevel)}`}>
                      {escalation.riskLevel?.toUpperCase() ?? 'NOT ASSESSED'}
                    </span>
                    <span className="text-slate-500">
                      {new Date(escalation.updatedAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
                {/*
                  The queue's one address. Reaching it still needs STAFF or
                  above, which a COACH is not -- this link was already bouncing
                  a coach off /admin, and whether coaches may read the
                  pseudonymous queue at all is a policy question rather than a
                  routing one.
                */}
                <Link
                  href="/admin/chatrestore-cases"
                  className="shrink-0 bg-white border border-slate-200 text-slate-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-50 transition-colors shadow-sm"
                >
                  Review case profile
                </Link>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
