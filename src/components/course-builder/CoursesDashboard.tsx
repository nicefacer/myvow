'use client'

/**
 * My Courses: the coach's course library and the entry point to the builder.
 * Create a course from scratch or import a course file; open any course to
 * keep building.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BookOpen, FileUp, GraduationCap, Layers, Loader2, Plus, Search, Sparkles } from 'lucide-react'
import { AiCourseWizard } from './AiCourseWizard'
import { createCourseRequest, importCourseRequest, mediaUrl } from './builder-api'
import { STATUS_LABEL, STATUS_STYLE, type CourseStatus } from './types'
import { formatMinutes } from '@/lib/course-builder/structure'
import { formatCurrency } from '@/lib/utils'
import { toast } from '@/components/ui/use-toast'

export type CourseSummary = {
  id: string
  slug: string
  title: string
  subtitle: string | null
  status: CourseStatus
  visibility: string
  priceCents: number
  currency: string
  thumbnailMediaId: string | null
  updatedAt: string
  publishedAt: string | null
  sectionCount: number
  lessonCount: number
  activityCount: number
  estimatedMinutes: number
  liveReleaseId: string | null
  studentCount: number
}

const FILTERS: { key: 'ALL' | CourseStatus; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'DRAFT', label: 'Drafts' },
  { key: 'IN_REVIEW', label: 'In review' },
  { key: 'PUBLISHED', label: 'Published' },
  { key: 'ARCHIVED', label: 'Archived' },
]

export function CoursesDashboard({ courses }: { courses: CourseSummary[] }) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [audience, setAudience] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<'ALL' | CourseStatus>('ALL')
  const [query, setQuery] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return courses.filter(
      (c) => (filter === 'ALL' || c.status === filter) && (!q || c.title.toLowerCase().includes(q) || (c.subtitle ?? '').toLowerCase().includes(q))
    )
  }, [courses, filter, query])

  const stats = {
    total: courses.length,
    published: courses.filter((c) => c.status === 'PUBLISHED').length,
    lessons: courses.reduce((n, c) => n + c.lessonCount, 0),
  }

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (title.trim().length < 3) return
    setBusy(true)
    try {
      const { course } = await createCourseRequest({ title: title.trim(), audience: audience.trim() || undefined })
      router.push(`/coach/provider-dashboard/courses/${course.id}`)
    } catch (err) {
      toast({ title: 'Could not create the course', description: (err as Error).message, variant: 'destructive' })
      setBusy(false)
    }
  }

  async function importFile(file: File) {
    setBusy(true)
    try {
      const text = await file.text()
      const { courseId } = await importCourseRequest(text)
      router.push(`/coach/provider-dashboard/courses/${courseId}`)
    } catch (err) {
      toast({ title: 'Import failed', description: (err as Error).message, variant: 'destructive' })
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Courses</h1>
          <p className="mt-1 text-slate-500">Build courses with lessons, videos, quizzes, reflections, worksheets and more.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-mv-plum hover:text-mv-plum disabled:opacity-50"
          >
            <FileUp className="w-4 h-4" /> Import course file
          </button>
          <input aria-label="Import course JSON file"
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void importFile(f)
            }}
          />
          <button
            type="button"
            onClick={() => setAiOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-mv-rose/40 bg-mv-rose/10 px-4 py-2 text-sm font-semibold text-mv-plum hover:bg-mv-rose/20"
          >
            <Sparkles className="w-4 h-4" /> Generate with AI
          </button>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-plum-800 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-plum-900"
          >
            <Plus className="w-4 h-4" /> New course
          </button>
        </div>
      </div>

      {aiOpen && <AiCourseWizard onClose={() => setAiOpen(false)} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={GraduationCap} label="Courses" value={stats.total} />
        <Stat icon={BookOpen} label="Published" value={stats.published} />
        <Stat icon={Layers} label="Lessons written" value={stats.lessons} />
      </div>

      {creating && (
        <form onSubmit={create} className="rounded-2xl border border-mv-plum/20 bg-white p-5 shadow-sm space-y-4">
          <h2 className="font-bold text-slate-900">Start a new course</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5" htmlFor="new-course-title">Course title</label>
              {/* The form opens from "New course", so focus moves into its first field. */}
              <input
                id="new-course-title"
                // eslint-disable-next-line jsx-a11y/no-autofocus
                autoFocus
                required
                minLength={3}
                maxLength={150}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-mv-plum focus:outline-none focus:ring-2 focus:ring-mv-plum/15"
                placeholder="e.g. Rebuilding Trust After Betrayal"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5" htmlFor="new-course-audience">Written for (optional)</label>
              <input
                id="new-course-audience"
                maxLength={60}
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-mv-plum focus:outline-none focus:ring-2 focus:ring-mv-plum/15"
                placeholder="e.g. Couples"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
              Cancel
            </button>
            <button type="submit" disabled={busy || title.trim().length < 3} className="inline-flex items-center gap-1.5 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Create and open builder
            </button>
          </div>
        </form>
      )}

      {courses.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`rounded-full px-3 py-1 text-sm ${filter === f.key ? 'bg-mv-plum text-white' : 'bg-white text-slate-600 border border-slate-200'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <label className="relative block sm:w-64">
            <span className="sr-only">Search your courses</span>
            <Search className="absolute left-3 top-1/2 w-4 h-4 -translate-y-1/2 text-slate-500" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your courses" className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm" />
          </label>
        </div>
      )}

      {courses.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <GraduationCap className="w-10 h-10 text-slate-300 mx-auto mb-4" />
          <h2 className="font-bold text-slate-900">Create your first course</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Organise it into sections and lessons, then add videos, reflections, quizzes, worksheets and journal prompts. You can preview it exactly as your students will see it.
          </p>
          <button type="button" onClick={() => setCreating(true)} className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white">
            <Plus className="w-4 h-4" /> New course
          </button>
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No courses match.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((c) => (
            <Link key={c.id} href={`/coach/provider-dashboard/courses/${c.id}`} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-colors hover:border-mv-rose/50">
              <div className="aspect-video bg-mv-mist-soft flex items-center justify-center overflow-hidden">
                {c.thumbnailMediaId ? (
                  // eslint-disable-next-line @next/next/no-img-element -- access-checked redirect route
                  <img src={mediaUrl(c.thumbnailMediaId)} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <GraduationCap className="w-10 h-10 text-mv-plum/30" />
                )}
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-bold text-slate-900 leading-snug group-hover:text-mv-plum">{c.title}</h3>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[c.status]}`}>{STATUS_LABEL[c.status]}</span>
                </div>
                {c.subtitle && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{c.subtitle}</p>}
                <p className="mt-3 text-xs text-slate-500">
                  {c.sectionCount} sections - {c.lessonCount} lessons - {c.activityCount} activities - {formatMinutes(c.estimatedMinutes)}
                </p>
                {c.liveReleaseId && (
                  <p className="mt-2 text-xs font-medium text-emerald-700">
                    Live - {c.studentCount} student{c.studentCount === 1 ? '' : 's'}
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">{c.priceCents === 0 ? 'Free' : formatCurrency(c.priceCents / 100, c.currency)}</span>
                  <span className="text-slate-500">Updated {new Date(c.updatedAt).toLocaleDateString()}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

function Stat({ icon: Icon, label, value }: { icon: typeof BookOpen; label: string; value: number }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-mv-mist text-mv-plum">
        <Icon className="w-5 h-5" />
      </div>
      <div>
        <p className="text-2xl font-bold text-slate-900 leading-none">{value}</p>
        <p className="text-xs text-slate-500 mt-1">{label}</p>
      </div>
    </div>
  )
}
