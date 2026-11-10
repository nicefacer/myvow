import { GraduationCap, Search } from 'lucide-react'
import { listPublicCourses } from '@/lib/course-builder/learning'
import { CourseCard } from '@/components/learn/CourseCard'
import { companyUrl } from '@/lib/company'

export const metadata = {
  alternates: { canonical: companyUrl('/learn') }, title: 'Courses from MyVow coaches' }
export const dynamic = 'force-dynamic'

/** The course marketplace: every listed course with a live, reviewed release. */
export default async function LearnPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams
  const courses = await listPublicCourses({ query: q, limit: 60 })
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="text-center">
        <GraduationCap className="mx-auto h-10 w-10 text-mv-rose-ink" />
        <h1 className="mt-3 font-serif text-3xl font-bold text-mv-plum sm:text-4xl">Courses from MyVow coaches</h1>
        <p className="mx-auto mt-3 max-w-2xl text-slate-600">
          Self-paced courses written by vetted Christian marriage and family coaches, reviewed by MyVow before they are published.
        </p>
        <form className="mx-auto mt-6 flex max-w-md items-center gap-2" action="/learn">
          <label className="relative flex-1">
            <span className="sr-only">Search courses</span>
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input name="q" defaultValue={q ?? ''} maxLength={100} placeholder="Search courses" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm" />
          </label>
          <button type="submit" className="rounded-xl bg-mv-plum px-4 py-2.5 text-sm font-semibold text-white">
            Search
          </button>
        </form>
      </div>
      {courses.length === 0 ? (
        <p className="mt-12 rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-500">{q ? 'No courses match your search.' : 'New courses are on their way.'}</p>
      ) : (
        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((c) => (
            <CourseCard key={c.id} course={c} />
          ))}
        </div>
      )}
    </div>
  )
}
