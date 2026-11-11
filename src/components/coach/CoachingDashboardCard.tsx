import Link from 'next/link'
import { ArrowRight, HeartHandshake } from 'lucide-react'
import { myCoaches } from '@/lib/coach/my-coaches'

export const MY_COACHES_HREF = '/client/dashboard/my-coaches'

/**
 * Overview entry to the student coaching dashboard. Renders only when the
 * client has engaged at least one coach (paid booking, session or enrolment);
 * otherwise nothing, so members without a coach see no empty promise.
 */
export async function CoachingDashboardCard({ userId }: { userId: string }) {
  // Best-effort: an optional overview card must never take the page down.
  let coaches: Awaited<ReturnType<typeof myCoaches>>
  try {
    coaches = await myCoaches(userId)
  } catch {
    return null
  }
  if (coaches.length === 0) return null

  return (
    <Link
      href={MY_COACHES_HREF}
      className="flex items-center justify-between gap-4 rounded-2xl border border-mv-rose/40 bg-mv-mist p-5 shadow-sm hover:border-mv-rose transition-colors group"
    >
      <div className="flex items-center gap-4">
        <div className="w-11 h-11 rounded-xl bg-white flex items-center justify-center shrink-0">
          <HeartHandshake className="w-5 h-5 text-mv-plum" />
        </div>
        <div>
          <p className="font-bold text-plum-950">Login to your coaching dashboard</p>
          <p className="text-sm text-slate-600 mt-0.5">
            {coaches.length === 1
              ? `Your sessions, courses and community with ${coaches[0].displayName}.`
              : `Your sessions, courses and community with your ${coaches.length} coaches.`}
          </p>
        </div>
      </div>
      <ArrowRight className="w-5 h-5 text-slate-500 group-hover:text-mv-rose-ink shrink-0" />
    </Link>
  )
}
