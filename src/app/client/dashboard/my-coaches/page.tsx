import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight, HeartHandshake } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { myCoaches } from '@/lib/coach/my-coaches'

export const metadata: Metadata = { title: 'My coaches - MyVow' }
export const dynamic = 'force-dynamic'

export default async function MyCoachesPage() {
  const user = await requireUser('/auth/c/login')
  const coaches = await myCoaches(user.id)

  return (
    <div className="max-w-3xl">
      <h1 className="font-serif text-2xl text-slate-900">My coaches</h1>
      <p className="mt-2 text-sm text-slate-600">
        Your sessions, courses and community, coach by coach.
      </p>

      {coaches.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <HeartHandshake className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm text-slate-500">You haven&apos;t engaged a coach yet.</p>
          <Link
            href="/client/dashboard/meet-your-coach"
            className="mt-4 inline-block rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white"
          >
            Meet your coach
          </Link>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {coaches.map((c) => (
            <Link
              key={c.coachProfileId}
              href={`/client/dashboard/my-coaches/${c.handle}`}
              className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 hover:border-mv-rose/60 transition"
            >
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-mv-mist">
                {c.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.avatar} alt="" className="h-full w-full object-cover" />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-slate-900 group-hover:text-mv-plum">
                  {c.displayName}
                </p>
                <p className="text-xs text-slate-500">Open your coaching dashboard</p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
