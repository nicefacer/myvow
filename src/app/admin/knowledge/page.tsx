import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ReviewQueue } from '@/components/knowledge/ReviewQueue'
import { programmeReport } from '@/lib/knowledge/prospects'
import { activeDenominations } from '@/lib/knowledge/tenancy'

export const metadata: Metadata = {
  title: 'Knowledge: Contributed Material | Admin',
  description: 'The review queue for contributed material, and the acquisition programme behind it.',
}

export const dynamic = 'force-dynamic'

/**
 * Where contributed material is read before anything is done with it.
 *
 * STAFF as well as administrators, matching the handlers behind it: reviewing
 * a rights grant and verifying who an institution is are librarian and
 * compliance work, and an ADMIN-only queue would be a queue nobody has time to
 * work. The registry entry (src/lib/admin-pages/registry.ts) is what lets
 * middleware admit STAFF to this page and to /api/admin/knowledge; this check
 * is the page's own, as every other admin page has.
 *
 * The counts above the queue are the honest ones. "Contributors waiting to be
 * verified" and "requests open" are both things somebody is waiting on us for,
 * so they are shown whether or not anybody wants to see them.
 */
const ALLOWED_ROLES: readonly string[] = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

export default async function AdminKnowledgePage() {
  const user = await requireUser('/auth/d/login')
  if (!ALLOWED_ROLES.includes(user.role)) redirect('/unauthorized')

  const denominations = await activeDenominations()

  const [pendingContributors, openRequests, withdrawalRequests, readyCount, trainingGrants] =
    await Promise.all([
      prisma.knowledgeContributor.count({ where: { status: 'PENDING' } }),
      prisma.resourceRequest.count({ where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } } }),
      prisma.resourceRequest.count({
        where: { kind: 'WITHDRAWAL', status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      }),
      prisma.knowledgeResource.count({ where: { status: 'READY' } }),
      prisma.resourcePermissionGrant.count({
        where: { supersededAt: null, allowModelTraining: true },
      }),
    ])

  const reports = await Promise.all(
    denominations.map(async (denomination) => ({
      denomination,
      report: await programmeReport(denomination.id),
    }))
  )

  return (
    <div className="space-y-8 p-6">
      <header>
        <h1 className="font-serif text-3xl text-slate-900">Contributed material</h1>
        <p className="mt-2 max-w-prose text-slate-700">
          Nothing contributed is transcribed, indexed or quoted until somebody here has read it.
          That is deliberate: transcription costs money per recording, and a rights claim is a claim
          until a person has looked at it beside the material.
        </p>
      </header>

      <section aria-labelledby="counts" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <h2 id="counts" className="sr-only">
          Counts
        </h2>
        <Stat label="Contributors to verify" value={pendingContributors} urgent={pendingContributors > 0} />
        <Stat label="Requests open" value={openRequests} urgent={openRequests > 0} />
        <Stat
          label="Withdrawals waiting"
          value={withdrawalRequests}
          urgent={withdrawalRequests > 0}
          note="A withdrawal is honoured, not weighed."
        />
        <Stat label="In the library" value={readyCount} />
        <Stat label="Grants allowing training" value={trainingGrants} />
      </section>

      <section aria-labelledby="queue">
        <h2 id="queue" className="mb-3 font-serif text-2xl text-slate-900">
          Waiting for review
        </h2>
        <ReviewQueue />
      </section>

      <section aria-labelledby="programme">
        <h2 id="programme" className="mb-3 font-serif text-2xl text-slate-900">
          The acquisition programme
        </h2>
        {reports.length === 0 ? (
          <p className="text-sm text-slate-600">
            No fellowship is set up yet. Seed one with <code>npm run knowledge:seed</code>.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {reports.map(({ denomination, report }) => (
              <Card key={denomination.slug}>
                <CardHeader>
                  <CardTitle className="text-lg">{denomination.name}</CardTitle>
                  <CardDescription>
                    {report.total} sources tracked, {report.onboarded} registered
                  </CardDescription>
                </CardHeader>
                <CardContent className="text-sm text-slate-700">
                  <p className="font-medium text-slate-900">
                    {report.resourcesContributed} items actually contributed
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    The only number here that activity cannot inflate. A hundred sources at
                    &quot;contacted&quot; is a hundred emails sent, which is not a library.
                  </p>
                  <ul className="mt-3 space-y-1 text-xs">
                    {Object.entries(report.byStage)
                      .filter(([, count]) => count > 0)
                      .map(([stage, count]) => (
                        <li key={stage}>
                          {stage.toLowerCase().replace(/_/g, ' ')}: {count}
                        </li>
                      ))}
                  </ul>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function Stat({
  label,
  value,
  urgent,
  note,
}: {
  label: string
  value: number
  urgent?: boolean
  note?: string
}) {
  return (
    <div
      className={`rounded-lg border p-4 ${
        urgent ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'
      }`}
    >
      <p className="text-2xl font-semibold text-slate-900">{value}</p>
      <p className="text-sm text-slate-700">{label}</p>
      {note && <p className="mt-1 text-xs text-slate-600">{note}</p>}
    </div>
  )
}
