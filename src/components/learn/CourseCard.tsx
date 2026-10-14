import Link from 'next/link'
import { GraduationCap } from 'lucide-react'
import type { CourseListing } from '@/lib/course-builder/learning'
import { formatMinutes } from '@/lib/course-builder/structure'
import { formatCurrency } from '@/lib/utils'

/** A marketplace card for a coach course, shared by the course directory, coach profiles and the member dashboard. */
export function CourseCard({ course, href }: { course: CourseListing; href?: string }) {
  return (
    <Link href={href ?? `/learn/${course.slug}`} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-colors hover:border-mv-rose/50">
      <div className="aspect-video bg-mv-mist-soft flex items-center justify-center overflow-hidden">
        {course.thumbnailMediaId ? (
          // eslint-disable-next-line @next/next/no-img-element -- access-checked redirect route
          <img src={`/api/media/objects/${course.thumbnailMediaId}`} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <GraduationCap className="w-10 h-10 text-mv-plum/30" />
        )}
      </div>
      <div className="p-4">
        <h3 className="font-bold text-slate-900 leading-snug group-hover:text-mv-plum">{course.title}</h3>
        {course.subtitle && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{course.subtitle}</p>}
        <p className="mt-2 text-xs text-slate-500">
          By {course.coach.displayName} - {course.lessonCount} lessons - {formatMinutes(course.estimatedMinutes)}
        </p>
        <p className="mt-2 text-sm font-semibold text-slate-800">{course.priceCents === 0 ? 'Free' : formatCurrency(course.priceCents / 100, course.currency)}</p>
      </div>
    </Link>
  )
}
