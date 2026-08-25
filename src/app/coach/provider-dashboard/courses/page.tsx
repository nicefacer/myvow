import Link from 'next/link'
import { BookOpen, Users } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { Badge } from '@/components/ui/badge'
import { format } from 'date-fns'

export const metadata = { title: 'My Courses | MyVow' }

export const dynamic = 'force-dynamic'

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-700',
  DRAFT: 'bg-slate-200 text-slate-600',
  COMPLETED: 'bg-blue-100 text-blue-700',
  SUSPENDED: 'bg-red-100 text-red-700',
}

/**
 * Courses are modelled as Programs — there is no separate Course table, so
 * this lists the real programs and their enrolment.
 */
export default async function CoachCoursesPage() {
  await requireUser('/auth/o/login')

  const programs = await prisma.program.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { beneficiaries: true, activities: true } } },
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Courses</h1>
          <p className="text-slate-500 mt-1">
            Programs you run, with live enrolment counts.
          </p>
        </div>
        <Link
          href="/coach/provider-dashboard/programs"
          className="bg-plum-800 hover:bg-plum-900 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm"
        >
          Manage programs
        </Link>
      </div>

      {programs.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-4" />
          <p className="text-sm text-slate-500">No programs have been created yet.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {programs.map((program) => (
            <div
              key={program.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-mv-rose/40 transition-colors"
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <h2 className="font-bold text-slate-900">{program.name}</h2>
                <span
                  className={`text-xs font-semibold px-2 py-0.5 rounded shrink-0 ${
                    STATUS_STYLE[program.status] ?? 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {program.status}
                </span>
              </div>

              {program.description && (
                <p className="text-sm text-slate-600 line-clamp-3 mb-4">{program.description}</p>
              )}

              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  {program._count.beneficiaries} enrolled
                </span>
                <Badge variant="outline" className="text-xs">
                  {program.category}
                </Badge>
              </div>

              <p className="text-xs text-slate-400 mt-3">
                Created {format(program.createdAt, 'd MMM yyyy')}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
