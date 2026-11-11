import { CalendarClock, ExternalLink } from 'lucide-react'
import { workspacePageUser } from '@/lib/chatrestore/page-user'
import { WorkspaceShell } from '@/components/ai/WorkspaceShell'
import { PreviewOutcome, TrainingNotice } from '@/components/ai/PreviewSurface'
import { mainSiteHref } from '@/lib/site-urls'

export const metadata = { title: 'Plan - ChatRestore' }
export const dynamic = 'force-dynamic'

/**
 * Plan -- scheduling work across days and weeks.
 *
 * This is the one preview surface that is not waiting on a weight. It is
 * waiting on a decision, and it has a real predecessor to point at: the
 * seven-day restoration plan already exists, generated from the member's
 * assessment, with a day's scripture, action, boundary, prayer and reflection
 * (RestorationPlan / PlanDay in prisma/schema.prisma, served at
 * /chatrestore/plan).
 *
 * So rather than describe scheduling in the abstract, the page sends anyone
 * who has a plan to the plan they have. The link is absolute: that page is on
 * the main site, and /chatrestore/* on this host rewrites into the /ai tree
 * where it does not exist, so a relative href would 404. That is the same
 * class of bug as the verification link this branch fixes, and it is avoided
 * the same way -- by naming the host rather than assuming it.
 */
export default async function PlanPage() {
  const user = await workspacePageUser()

  return (
    <WorkspaceShell
      user={user}
      active="plan"
      title="Plan"
      subtitle="Scheduling: deciding when the work happens, not just what it is. Restoration takes weeks, and a list of next steps with no day attached to them is a list that does not get done."
    >
      <div className="space-y-6">
        <TrainingNotice>
          Scheduling is coming. What exists today is the seven-day restoration plan, which is
          generated from your assessment -- a day at a time, with the scripture, the one action,
          the boundary and the prayer for that day.
        </TrainingNotice>

        <a
          href={mainSiteHref('/chatrestore/plan')}
          className="flex items-start gap-3.5 rounded-2xl border border-white/10 bg-[#1f1f1f] p-5 transition hover:border-white/20 hover:bg-[#242424]"
        >
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5">
            <CalendarClock className="h-5 w-5 text-mv-rose" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-sm font-medium text-white">
              Your seven-day restoration plan
              <ExternalLink className="h-3.5 w-3.5 text-[#8f8f8f]" />
            </span>
            <span className="mt-1 block text-sm leading-relaxed text-[#b4b4b4]">
              Open the plan you have now. If you have not been through the assessment yet, it
              starts there.
            </span>
          </span>
        </a>

        <PreviewOutcome
          title="What scheduling will add"
          points={[
            'Put a day and a time against a next step the model gave you, instead of leaving it on a list.',
            'Carry a step forward when the day passes, rather than marking it failed.',
            'Hold the week in view, so a hard conversation on Saturday shapes what Thursday is for.',
            'Remind you only if you ask it to, and never in a way that names what the reminder is about.',
          ]}
        />
      </div>
    </WorkspaceShell>
  )
}
