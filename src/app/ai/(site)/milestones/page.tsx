import Link from 'next/link'
import { CheckCircle2, CircleDashed, CircleDot, AlertOctagon } from 'lucide-react'
import { format } from 'date-fns'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { activeGrantFor } from '@/lib/access-gate'
import type { MilestoneStatus } from '@prisma/client'

/**
 * Confidential, not marketing.
 *
 * This page was fully public and carried indexable marketing copy, while the
 * admin screen that publishes to it called it "the investor-facing roadmap" --
 * which reads as gated but was not. Anything published here went straight onto
 * the open web. It is now behind the same per-viewer grant as the roadmap.
 */
export const metadata = {
  title: 'Milestones',
  robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

const STATUS_META: Record<
  MilestoneStatus,
  { label: string; icon: typeof CheckCircle2; chip: string; dot: string }
> = {
  COMPLETED: {
    label: 'Shipped',
    icon: CheckCircle2,
    chip: 'bg-leaf-500/15 text-leaf-300 border-leaf-400/25',
    dot: 'bg-leaf-400',
  },
  IN_PROGRESS: {
    label: 'In progress',
    icon: CircleDot,
    chip: 'bg-mv-rose/15 text-mv-rose-ink border-mv-rose/30',
    dot: 'bg-mv-rose',
  },
  PLANNED: {
    label: 'Planned',
    icon: CircleDashed,
    chip: 'bg-white/[0.06] text-white/55 border-white/15',
    dot: 'bg-white/30',
  },
  BLOCKED: {
    label: 'Blocked',
    icon: AlertOctagon,
    chip: 'bg-amber-400/15 text-amber-200 border-amber-400/30',
    dot: 'bg-amber-400',
  },
}

export default async function AiMilestonesPage() {
  // Ahead of the query: an ungranted visitor must not learn even how many
  // milestones exist.
  const grant = await activeGrantFor('MILESTONES')
  if (!grant) redirect('/milestones/login')

  const milestones = await prisma.aiMilestone.findMany({
    where: { isPublished: true },
    // Dated milestones first in date order; undated ones fall to the end.
    orderBy: [{ targetDate: 'asc' }, { sortOrder: 'asc' }],
  })

  // Group by period, keeping the order the query established.
  const periods: { period: string; items: typeof milestones }[] = []
  for (const milestone of milestones) {
    const existing = periods.find((p) => p.period === milestone.period)
    if (existing) existing.items.push(milestone)
    else periods.push({ period: milestone.period, items: [milestone] })
  }

  const shipped = milestones.filter((m) => m.status === 'COMPLETED').length
  const active = milestones.filter((m) => m.status === 'IN_PROGRESS').length

  return (
    <>
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20 md:py-24">
          <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">Milestones</p>
          <h1 className="mt-4 max-w-3xl font-serif text-4xl font-bold leading-tight md:text-5xl">
            The delivery record
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/65">
            What we have shipped, what is underway, and what is next. Maintained by the team as work
            lands, not rewritten before a raise.
          </p>

          {milestones.length > 0 && (
            <div className="mt-10 flex flex-wrap gap-4">
              {[
                { label: 'Shipped', value: shipped },
                { label: 'In progress', value: active },
                { label: 'Tracked total', value: milestones.length },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-4"
                >
                  <p className="text-2xl font-bold tabular-nums">{stat.value}</p>
                  <p className="mt-0.5 text-xs uppercase tracking-wider text-white/70">
                    {stat.label}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="container mx-auto px-4 py-16">
        {periods.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-20 text-center">
            <CircleDashed className="mx-auto h-8 w-8 text-white/25" />
            <p className="mt-5 font-semibold text-white/70">No milestones published yet</p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-white/45">
              Milestones are maintained from the MyVow back office. Once published there, they
              appear on this page for investors.
            </p>
          </div>
        ) : (
          <div className="space-y-14">
            {periods.map((group) => (
              <div key={group.period}>
                <div className="flex items-center gap-4">
                  <h2 className="font-serif text-2xl font-bold">{group.period}</h2>
                  <span className="h-px flex-1 bg-white/10" />
                </div>

                <ol className="mt-8 space-y-4">
                  {group.items.map((milestone) => {
                    const meta = STATUS_META[milestone.status]
                    return (
                      <li
                        key={milestone.id}
                        className="relative rounded-2xl border border-white/10 bg-white/[0.03] p-7 pl-9"
                      >
                        <span
                          className={`absolute left-0 top-7 h-[calc(100%-3.5rem)] w-1 rounded-r ${meta.dot}`}
                          aria-hidden
                        />
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <h3 className="text-lg font-semibold leading-snug">{milestone.title}</h3>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${meta.chip}`}
                          >
                            <meta.icon className="h-3.5 w-3.5" />
                            {meta.label}
                          </span>
                        </div>

                        <p className="mt-3 max-w-3xl leading-relaxed text-white/60">
                          {milestone.summary}
                        </p>

                        {milestone.detail && (
                          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-white/45">
                            {milestone.detail}
                          </p>
                        )}

                        {milestone.status === 'IN_PROGRESS' && (
                          <div className="mt-5 max-w-sm">
                            <div className="flex items-center justify-between text-xs text-white/45">
                              <span>Progress</span>
                              <span className="tabular-nums">{milestone.progress}%</span>
                            </div>
                            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                              <div
                                className="h-full rounded-full bg-mv-rose"
                                style={{ width: `${Math.min(100, Math.max(0, milestone.progress))}%` }}
                              />
                            </div>
                          </div>
                        )}

                        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/35">
                          {milestone.targetDate && (
                            <span>Target {format(milestone.targetDate, 'd MMM yyyy')}</span>
                          )}
                          {milestone.completedAt && (
                            <span>Shipped {format(milestone.completedAt, 'd MMM yyyy')}</span>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="border-t border-white/10">
        <div className="container mx-auto px-4 py-16 text-center">
          <h2 className="font-serif text-2xl font-bold">Backing the build</h2>
          <p className="mx-auto mt-3 max-w-lg text-white/60">
            The funding page covers the round, the use of proceeds and how to reach us.
          </p>
          <Link
            href="/funding"
            className="mt-7 inline-block rounded-xl bg-mv-rose px-6 py-3 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
          >
            See the funding page
          </Link>
        </div>
      </section>
    </>
  )
}
