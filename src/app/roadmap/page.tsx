import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { activeGrantIdFromCookie, grantIsUsable, ROADMAP_COOKIE } from '@/lib/roadmap-access'
import { DIVISIONS } from '@/lib/divisions/registry'
import { MILESTONES } from '@/lib/roadmap-content'

/**
 * The grant row is re-read on every request rather than trusted from the
 * cookie, which is what makes revocation take effect on the next page load
 * instead of whenever a self-describing token happens to expire.
 */
export const dynamic = 'force-dynamic'

export const metadata = { robots: { index: false, follow: false } }

export default async function RoadmapPage() {
  const cookieStore = await cookies()
  const grantId = activeGrantIdFromCookie(cookieStore.get(ROADMAP_COOKIE)?.value)
  if (!grantId) redirect('/roadmap/login')

  const grant = await prisma.roadmapAccessGrant.findUnique({ where: { id: grantId } })
  if (!grant || !grantIsUsable(grant)) redirect('/roadmap/login')

  return (
    <main className="mx-auto max-w-4xl px-6 py-12 text-slate-800">
      <p className="text-xs uppercase tracking-widest text-slate-400">Confidential</p>
      <h1 className="mt-2 font-serif text-3xl text-slate-900">
        MyVow — Version &amp; Milestone Roadmap
      </h1>
      <p className="mt-2 text-sm text-slate-500">
        Shared with {grant.label}. Not for redistribution.
      </p>

      <div className="mt-8 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-medium">MVP scope: marriage counselling only.</p>
        <p className="mt-1">
          Version 1.0 is what launches. Everything below it is planned, not
          built &mdash; declared in the codebase so that adding one is data
          entry, and refused at runtime so a half-built division cannot be
          reached early.
        </p>
      </div>

      <section className="mt-12">
        <h2 className="font-serif text-2xl text-slate-900">Release milestones</h2>
        <ol className="mt-6 space-y-8">
          {MILESTONES.map((m) => (
            <li key={m.version} className="border-l-2 border-slate-200 pl-5">
              <h3 className="font-medium text-slate-900">
                Version {m.version} — {m.name}
              </h3>
              <ul className="mt-2 space-y-1 text-sm text-slate-600">
                {m.divisionIds.map((id) => (
                  <li key={id}>{DIVISIONS.find((d) => d.id === id)?.title ?? id}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-14">
        <h2 className="font-serif text-2xl text-slate-900">Division architectures</h2>
        <p className="mt-2 text-sm text-slate-500">
          What each division would take to build: corpus, guardrail, compliance
          regime and the schema it needs that does not exist yet.
        </p>

        <div className="mt-8 space-y-6">
          {DIVISIONS.map((d) => (
            <article
              key={d.id}
              className="rounded-lg border border-slate-200 bg-white p-5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium text-slate-900">{d.title}</h3>
                <span
                  className={
                    d.status === 'LIVE'
                      ? 'rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800'
                      : 'rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600'
                  }
                >
                  v{d.version} &middot; {d.status}
                </span>
              </div>

              <dl className="mt-4 space-y-3 text-sm">
                <div>
                  <dt className="font-medium text-slate-700">Guardrail</dt>
                  <dd className="mt-0.5 text-slate-600">{d.guardrail}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-700">Compliance</dt>
                  <dd className="mt-0.5 text-slate-600">{d.compliance.join(', ')}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-700">Where the data comes from</dt>
                  <dd className="mt-0.5">
                    <ul className="list-disc space-y-0.5 pl-5 text-slate-600">
                      {d.dataSources.map((src) => (
                        <li key={src}>{src}</li>
                      ))}
                    </ul>
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-700">Schema it still needs</dt>
                  <dd className="mt-0.5">
                    <ul className="list-disc space-y-0.5 pl-5 text-slate-600">
                      {d.schemaExtensions.map((ext) => (
                        <li key={ext}>{ext}</li>
                      ))}
                    </ul>
                  </dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}
