import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { getIdentities } from '@/lib/identity'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { churchMemberView } from '@/lib/church/member-view'
import { canAdminister } from '@/lib/church/membership'
import { churchEngagementView } from '@/lib/church/analytics'
import { sermonScriptureReport } from '@/lib/sermons/scripture-check'
import { churchBillingView } from '@/lib/church/billing'
import { seatUsage } from '@/lib/church/seats'
import { ChurchRoster } from '@/components/church/ChurchRoster'
import { SermonManager, type SermonRow } from '@/components/church/SermonManager'
import { ChurchBillingPanel } from '@/components/church/ChurchBillingPanel'
import { TheologyComparisonSettings } from '@/components/church/TheologyComparisonSettings'
import { TheologyCurator, type CuratedQuestionRow } from '@/components/church/TheologyCurator'
import { readTheologySettings } from '@/lib/theology/settings'
import { listChurchQuestions } from '@/lib/theology/curation'

export const metadata = { title: 'Church | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * The church portal.
 *
 * Gated here rather than in src/middleware.ts, deliberately: church
 * administrators are not a global Role, they are users holding an ADMIN
 * membership. Every other portal in this codebase is gated by the role
 * hierarchy in middleware, and this one cannot be.
 */
export default async function ChurchDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ billing?: string }>
}) {
  const { billing: billingParam } = await searchParams
  const billingNotice =
    billingParam === 'success' ? 'success' : billingParam === 'cancelled' ? 'cancelled' : null

  const session = await getServerSession(authOptions)
  if (!session?.user?.email) redirect('/auth/c/login?callbackUrl=/church/dashboard')

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const membership = user
    ? await prisma.churchMembership.findFirst({
        where: { userId: user.id, status: 'ACTIVE' },
        select: {
          churchId: true,
          role: true,
          church: {
            select: {
              name: true,
              subscriptionTier: true,
              maxMemberLicenses: true,
              billingStatus: true,
              stripeCustomerId: true,
            },
          },
        },
      })
    : null

  if (!membership || !canAdminister(membership.role)) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <h1 className="font-serif text-2xl">Church</h1>
        <p className="mt-3 text-sm text-slate-600">
          You do not administer a church on MyVow. If your church uses MyVow and you should
          have access, ask an existing administrator to invite you.
        </p>
      </div>
    )
  }

  const rows = await prisma.churchMembership.findMany({
    where: { churchId: membership.churchId, status: { in: ['INVITED', 'ACTIVE'] } },
    orderBy: [{ status: 'asc' }, { invitedAt: 'desc' }],
    select: {
      id: true,
      role: true,
      status: true,
      acceptedAt: true,
      // Name comes from the sealed identity record, not a User join, so this
      // survives the plaintext drop. A church is the controller of its own
      // roster, so its admin is an entitled viewer -- a straight resolve, not
      // an audited staff reveal.
      userId: true,
    },
  })

  const identities = await getIdentities(rows.map((r) => r.userId))

  const members = rows.map((row) => {
    const identity = identities.get(row.userId)
    return {
      id: row.id,
      ...churchMemberView({
        memberName:
          [identity?.firstName, identity?.lastName].filter(Boolean).join(' ').trim() || 'Member',
        role: row.role,
        status: row.status,
        joinedAt: row.acceptedAt,
      }),
    }
  }) as {
    id: string
    memberName: string
    role: 'MEMBER' | 'LEADER' | 'ADMIN'
    status: 'INVITED' | 'ACTIVE' | 'REMOVED'
    joinedAt: string | null
  }[]

  const sermonRows = await prisma.knowledgeDocument.findMany({
    where: { churchId: membership.churchId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: {
      id: true,
      title: true,
      author: true,
      publishedOn: true,
      sourceType: true,
      status: true,
      takedownAt: true,
      createdAt: true,
      lastError: true,
    },
  })

  // Computed live and suppressed on every render. ChurchDashboardMetric is
  // not read here: its counts are stored before suppression.
  const engagement = await churchEngagementView(membership.churchId)
  const scriptureReport = await sermonScriptureReport(
    membership.churchId,
    sermonRows.map((s) => s.id)
  )
  const billing = churchBillingView(membership.church)
  const seats = await seatUsage(membership.churchId)

  // The comparison engine's two church-facing surfaces. Read here rather than
  // fetched by the components so the panels render filled on first paint --
  // a curation screen that flashes empty reads as "nothing curated", which is
  // the one thing it must not say falsely.
  const theologySettings = await readTheologySettings(membership.churchId)
  const curatedQuestions = (await listChurchQuestions(
    membership.churchId
  )) as unknown as CuratedQuestionRow[]

  const initialSermons: SermonRow[] = sermonRows.map((s) => ({
    id: s.id,
    title: s.title,
    // The row type this panel renders still calls it the preacher, which is
    // the right word for a church reading its own sermons. Only the column
    // was renamed, because the same column answers for a book's author.
    preacher: s.author,
    preachedOn: s.publishedOn ? s.publishedOn.toISOString() : null,
    sourceType: s.sourceType,
    status: s.status as 'PENDING' | 'READY' | 'FAILED',
    takedownAt: s.takedownAt ? s.takedownAt.toISOString() : null,
    createdAt: s.createdAt.toISOString(),
    lastError: s.lastError,
    scripture: scriptureReport.get(s.id) ?? null,
  }))

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="font-serif text-2xl">{membership.church.name}</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your congregation on MyVow. Manage congregational members, the sermons ChatRestore can
          draw on for them, and the research subjects your people study.
        </p>
      </div>

      <Card className="border-slate-200 bg-slate-50">
        <CardContent className="pt-6">
          <p className="text-sm text-slate-700">
            MyVow does not show you what your members do here. Whether someone is using the
            assistant, journalling, or working with a counselor is between them, their
            counselor and God &mdash; not something this page will ever tell you.
          </p>
          <p className="mt-2 text-sm text-slate-700">
            The figures below are counts across your whole congregation, never a person. A
            count that would rest on fewer than {engagement.suppressionFloor} members is
            withheld, and nothing about counseling, pastoral care or crisis is counted for
            you at all.
          </p>
        </CardContent>
      </Card>

      <Card data-testid="seat-usage">
        <CardHeader>
          <CardTitle className="text-base text-slate-800">Member seats</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-2xl font-bold text-slate-900" data-seat="active">
              {seats.active}
            </span>
            <span className="text-slate-500">
              of {seats.limit} seats used
              {seats.invited > 0 ? `, ${seats.invited} invited and not yet accepted` : ''}.
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            {seats.remaining > 0
              ? `${seats.remaining} seat${seats.remaining === 1 ? '' : 's'} left. New invitations are refused once the plan is full.`
              : 'All seats are in use. Remove a member or move to a larger plan before inviting anyone else.'}
          </p>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base text-slate-800">Congregational engagement</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="flex flex-col-reverse bg-white p-4 rounded-lg border border-slate-200" data-figure="active-members">
                <dt className="text-xs text-slate-500 font-medium">Active members</dt>
                <dd className="text-2xl font-bold text-slate-900">{engagement.activeMembers}</dd>
              </div>
              <div className="flex flex-col-reverse bg-white p-4 rounded-lg border border-slate-200" data-figure="using-courses">
                <dt className="text-xs text-slate-500 font-medium">
                  Using preparation and learning courses, last {engagement.windowDays} days
                </dt>
                <dd className="text-2xl font-bold text-slate-900">
                  {engagement.usingCourses.suppressed ? 'Withheld' : engagement.usingCourses.value}
                </dd>
              </div>
              <div className="flex flex-col-reverse bg-white p-4 rounded-lg border border-slate-200" data-figure="sermons-indexed">
                <dt className="text-xs text-slate-500 font-medium">Sermons indexed</dt>
                <dd className="text-2xl font-bold text-slate-900">{engagement.sermonsIndexed}</dd>
              </div>
            </dl>
            {engagement.usingCourses.suppressed ? (
              <p className="mt-3 text-xs text-slate-500">
                Withheld because either the members using courses or the members not using
                them number fewer than {engagement.suppressionFloor}. Showing either would let
                the other be worked out from your member count.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base text-slate-800">Plan and billing</CardTitle>
          </CardHeader>
          <CardContent>
            <ChurchBillingPanel
              churchId={membership.churchId}
              billing={billing}
              notice={billingNotice}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Members</CardTitle>
        </CardHeader>
        <CardContent>
          <ChurchRoster churchId={membership.churchId} initial={members} />
        </CardContent>
      </Card>

      <div>
        <SermonManager churchId={membership.churchId} initialSermons={initialSermons} />
      </div>

      <TheologyComparisonSettings
        churchId={membership.churchId}
        initial={theologySettings}
      />

      <TheologyCurator
        churchId={membership.churchId}
        initialQuestions={curatedQuestions}
      />
    </div>
  )
}
