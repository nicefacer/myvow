'use client'

/**
 * Course details: title, description, audience, outcomes, price, visibility
 * and cover image, plus the readiness checklist that must be empty before the
 * course can be submitted for review.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ImagePlus, Loader2, Plus, Trash2 } from 'lucide-react'
import { allowedCourseCurrencies } from '@/lib/course-builder/schemas'
import type { ReadinessIssue } from '@/lib/course-builder/readiness'
import { uploadMedia, mediaUrl } from './builder-api'
import type { BuilderCourse, Selection } from './types'
import { toast } from '@/components/ui/use-toast'

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-mv-plum focus:outline-none focus:ring-2 focus:ring-mv-plum/15 disabled:bg-slate-50'
const labelClass = 'block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5'

export type CourseDetailsPatch = Partial<
  Pick<
    BuilderCourse,
    'title' | 'subtitle' | 'description' | 'category' | 'audience' | 'learningOutcomes' | 'priceCents' | 'currency' | 'visibility' | 'thumbnailMediaId'
  >
>

const CURRENCIES = allowedCourseCurrencies({ NEXT_PUBLIC_COURSE_CURRENCIES: process.env.NEXT_PUBLIC_COURSE_CURRENCIES } as unknown as NodeJS.ProcessEnv)

export function CourseSettingsPanel({
  course,
  readOnly,
  readiness,
  onChange,
  onSelect,
}: {
  course: BuilderCourse
  readOnly: boolean
  readiness: ReadinessIssue[]
  onChange: (patch: CourseDetailsPatch, opts?: { immediate?: boolean }) => void
  onSelect: (s: Selection) => void
}) {
  const [uploading, setUploading] = useState<number | null>(null)
  const [priceText, setPriceText] = useState((course.priceCents / 100).toFixed(2))
  const thumbInput = useRef<HTMLInputElement>(null)

  async function uploadThumb(file: File) {
    setUploading(0)
    try {
      const mediaId = await uploadMedia(file, 'course-image', course.id, setUploading)
      onChange({ thumbnailMediaId: mediaId }, { immediate: true })
    } catch (err) {
      toast({ title: 'Upload failed', description: (err as Error).message, variant: 'destructive' })
    } finally {
      setUploading(null)
    }
  }

  function commitPrice(text: string) {
    const value = Number.parseFloat(text)
    if (!Number.isFinite(value) || value < 0) {
      setPriceText((course.priceCents / 100).toFixed(2))
      return
    }
    const cents = Math.round(value * 100)
    setPriceText((cents / 100).toFixed(2))
    if (cents !== course.priceCents) onChange({ priceCents: cents }, { immediate: true })
  }

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="flex items-center gap-2 font-bold text-slate-900 mb-3">
          {readiness.length === 0 ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <AlertTriangle className="w-5 h-5 text-amber-500" />}
          {readiness.length === 0 ? 'Ready to submit for review' : `${readiness.length} thing${readiness.length === 1 ? '' : 's'} to finish before review`}
        </h3>
        {readiness.length > 0 && (
          <ul className="space-y-1.5 text-sm">
            {readiness.slice(0, 25).map((issue, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="text-left text-slate-700 hover:text-mv-plum hover:underline"
                  onClick={() =>
                    onSelect(
                      issue.activityId
                        ? { kind: 'activity', id: issue.activityId }
                        : issue.lessonId
                          ? { kind: 'lesson', id: issue.lessonId }
                          : issue.sectionId
                            ? { kind: 'section', id: issue.sectionId }
                            : { kind: 'course' }
                    )
                  }
                >
                  {issue.message}
                </button>
              </li>
            ))}
            {readiness.length > 25 && <li className="text-slate-500">and {readiness.length - 25} more.</li>}
          </ul>
        )}
      </section>

      <section className="grid gap-5 lg:grid-cols-[1fr_260px]">
        <div className="space-y-4">
          <div>
            <label className={labelClass} htmlFor="course-title">Title</label>
            <input id="course-title" className={inputClass} value={course.title} maxLength={150} disabled={readOnly} onChange={(e) => onChange({ title: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} htmlFor="course-subtitle">Subtitle</label>
            <input id="course-subtitle" className={inputClass} value={course.subtitle ?? ''} maxLength={200} disabled={readOnly} onChange={(e) => onChange({ subtitle: e.target.value || null })} />
          </div>
          <div>
            <label className={labelClass} htmlFor="course-description">Description</label>
            <textarea id="course-description" className={inputClass} rows={6} value={course.description} maxLength={20_000} disabled={readOnly} onChange={(e) => onChange({ description: e.target.value })} />
            <p className="mt-1 text-xs text-slate-500">{course.description.trim().length} characters -- at least 80 are needed to submit.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="course-category">Category</label>
              <input id="course-category" className={inputClass} value={course.category ?? ''} maxLength={60} disabled={readOnly} placeholder="e.g. Healing after betrayal" onChange={(e) => onChange({ category: e.target.value || null })} />
            </div>
            <div>
              <label className={labelClass} htmlFor="course-audience">Written for</label>
              <input id="course-audience" className={inputClass} value={course.audience ?? ''} maxLength={60} disabled={readOnly} placeholder="e.g. Couples, Wives, Husbands" onChange={(e) => onChange({ audience: e.target.value || null })} />
            </div>
          </div>
        </div>

        <div>
          <span className={labelClass}>Cover image</span>
          <div className="aspect-video overflow-hidden rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center">
            {course.thumbnailMediaId ? (
              // eslint-disable-next-line @next/next/no-img-element -- access-checked redirect route
              <img src={mediaUrl(course.thumbnailMediaId)} alt="Course cover" className="h-full w-full object-cover" />
            ) : (
              <ImagePlus className="w-8 h-8 text-slate-300" />
            )}
          </div>
          {!readOnly && (
            <>
              <button type="button" disabled={uploading !== null} onClick={() => thumbInput.current?.click()} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:border-mv-plum hover:text-mv-plum disabled:opacity-50">
                {uploading !== null ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="w-4 h-4 animate-spin" /> {Math.round(uploading * 100)}%
                  </span>
                ) : course.thumbnailMediaId ? (
                  'Replace cover'
                ) : (
                  'Upload cover'
                )}
              </button>
              <input aria-label="Upload cover image"
                ref={thumbInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void uploadThumb(f)
                }}
              />
            </>
          )}
        </div>
      </section>

      <section>
        <span className={labelClass}>What students will be able to do</span>
        <div className="space-y-2">
          {course.learningOutcomes.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input aria-label={`Learning outcome ${i + 1}`}
                className={inputClass}
                value={o}
                maxLength={300}
                disabled={readOnly}
                onChange={(e) => onChange({ learningOutcomes: course.learningOutcomes.map((x, j) => (j === i ? e.target.value : x)) })}
                onBlur={() => {
                  if (!o.trim()) onChange({ learningOutcomes: course.learningOutcomes.filter((_, j) => j !== i) }, { immediate: true })
                }}
              />
              {!readOnly && (
                <button type="button" aria-label="Remove outcome" className="p-1 text-slate-500 hover:text-red-600" onClick={() => onChange({ learningOutcomes: course.learningOutcomes.filter((_, j) => j !== i) }, { immediate: true })}>
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
          {!readOnly && course.learningOutcomes.length < 20 && (
            <button
              type="button"
              onClick={() => onChange({ learningOutcomes: [...course.learningOutcomes.filter((x) => x.trim()), 'New outcome'] })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 hover:border-mv-plum hover:text-mv-plum"
            >
              <Plus className="w-4 h-4" /> Add outcome
            </button>
          )}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={labelClass} htmlFor="course-price">Price</label>
          <input
            id="course-price"
            className={inputClass}
            inputMode="decimal"
            value={priceText}
            disabled={readOnly}
            onChange={(e) => setPriceText(e.target.value.replace(/[^0-9.]/g, ''))}
            onBlur={(e) => commitPrice(e.target.value)}
          />
          <p className="mt-1 text-xs text-slate-500">0.00 makes the course free.</p>
        </div>
        <div>
          <label className={labelClass} htmlFor="course-currency">Currency</label>
          <select id="course-currency" className={inputClass} value={course.currency} disabled={readOnly || CURRENCIES.length < 2} onChange={(e) => onChange({ currency: e.target.value }, { immediate: true })}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="course-visibility">Visibility once published</label>
          <select id="course-visibility" className={inputClass} value={course.visibility} disabled={readOnly} onChange={(e) => onChange({ visibility: e.target.value as BuilderCourse['visibility'] }, { immediate: true })}>
            <option value="PUBLIC">Listed in the marketplace</option>
            <option value="UNLISTED">Unlisted (link only)</option>
            <option value="PRIVATE">Private (only you)</option>
          </select>
        </div>
      </section>
    </div>
  )
}
