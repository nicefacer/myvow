import Link from 'next/link'
import { GraduationCap } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { listPublicCourses, myEnrollments } from '@/lib/course-builder/learning'
import { CourseCard } from '@/components/learn/CourseCard'

export const metadata = { title: 'My Courses · MyVow' }
export const dynamic = 'force-dynamic'

/** The member's enrolled courses, with progress, and courses to explore. */
export default async function MyCoursesPage({ searchParams }: { searchParams: Promise<{ purchase?: string }> }) {
  const { purchase } = await searchParams
  const user = await requireUser('/auth/c/login')
  const [mine, explore] = await Promise.all([myEnrollments(user.id), listPublicCourses({ limit: 6 })])
  const enrolledIds = new Set(mine.map((m) => m.courseId))
  const suggestions = explore.filter((c) => !enrolledIds.has(c.id))

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Courses</h1>
        <p className="mt-1 text-slate-500">Pick up where you left off.</p>
      </div>

      {purchase === 'cancelled' && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Checkout was cancelled. You have not been charged.</p>
      )}

      {mine.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <GraduationCap className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm text-slate-500">You have not enrolled in a course yet.</p>
          <Link href="/learn" className="mt-4 inline-block rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white">
            Browse courses
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {mine.map((c) => (
            <Link key={c.courseId} href={`/client/dashboard/courses/${c.courseId}`} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm hover:border-mv-rose/50">
              <div className="aspect-video bg-mv-mist-soft flex items-center justify-center overflow-hidden">
                {c.thumbnailMediaId ? (
                  // eslint-disable-next-line @next/next/no-img-element -- access-checked redirect route
                  <img src={`/api/media/objects/${c.thumbnailMediaId}`} alt="" className="h-full w-full object-cover" />
                ) : (
                  <GraduationCap className="h-10 w-10 text-mv-plum/30" />
                )}
              </div>
              <div className="p-4">
                <h2 className="font-bold text-slate-900 group-hover:text-mv-plum">{c.title}</h2>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-mv-leaf" style={{ width: `${c.completedAt ? 100 : c.progressPct}%` }} />
                </div>
                <p className="mt-1 text-xs text-slate-500">{c.completedAt ? 'Completed' : `${c.progressPct}% complete`}</p>
              </div>
            </Link>
          ))}
        </div>
      )}

      {suggestions.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-900">Explore courses</h2>
            <Link href="/learn" className="text-sm font-semibold text-mv-plum hover:underline">
              See all
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {suggestions.map((c) => (
              <CourseCard key={c.id} course={c} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
