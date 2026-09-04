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
        {/* Wide content scrolls inside its own container so the page body never does. */}
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-300 text-left">
                <th className="py-2 pr-4 font-medium">Division</th>
                <th className="py-2 pr-4 font-medium">Version</th>
                <th className="py-2 pr-4 font-medium">Compliance</th>
                <th className="py-2 pr-4 font-medium">Safety priority</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {DIVISIONS.map((d) => (
                <tr key={d.id} className="border-b border-slate-100">
                  <td className="py-2 pr-4">{d.title}</td>
                  <td className="py-2 pr-4 tabular-nums">{d.version}</td>
                  <td className="py-2 pr-4 text-slate-600">{d.compliance.join(', ')}</td>
                  <td className="py-2 pr-4 text-slate-600">{d.safetyPriority}</td>
                  <td className="py-2">
                    <span
                      className={
                        d.status === 'LIVE'
                          ? 'rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800'
                          : 'rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600'
                      }
                    >
                      {d.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  )
}
