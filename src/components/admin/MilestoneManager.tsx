'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, EyeOff, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useModalA11y } from '@/hooks/use-modal-a11y'

export interface AdminMilestone {
  id: string
  title: string
  summary: string
  detail: string | null
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'BLOCKED'
  period: string
  targetDate: string | null
  completedAt: string | null
  progress: number
  sortOrder: number
  isPublished: boolean
}

const STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED'] as const

const STATUS_STYLE: Record<string, string> = {
  PLANNED: 'bg-slate-100 text-slate-700',
  IN_PROGRESS: 'bg-blue-100 text-blue-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  BLOCKED: 'bg-amber-100 text-amber-800',
}

/** An empty milestone for the create form. */
function blank(): AdminMilestone {
  return {
    id: '',
    title: '',
    summary: '',
    detail: '',
    status: 'PLANNED',
    period: '',
    targetDate: null,
    completedAt: null,
    progress: 0,
    sortOrder: 0,
    isPublished: false,
  }
}

/** `2026-08-26T00:00:00.000Z` → `2026-08-26`, for a date input. */
function toDateInput(iso: string | null): string {
  return iso ? iso.slice(0, 10) : ''
}

/** `2026-08-26` → ISO datetime, or null when cleared. */
function fromDateInput(value: string): string | null {
  return value ? new Date(`${value}T00:00:00.000Z`).toISOString() : null
}

export function MilestoneManager({ milestones }: { milestones: AdminMilestone[] }) {
  const router = useRouter()
  const [editing, setEditing] = useState<AdminMilestone | null>(null)
  const editorRef = useModalA11y<HTMLFormElement>(editing !== null, { onClose: () => setEditing(null) })
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!editing) return

    setSaving(true)
    setError(null)

    const body = {
      title: editing.title,
      summary: editing.summary,
      detail: editing.detail || null,
      status: editing.status,
      period: editing.period,
      targetDate: editing.targetDate,
      completedAt: editing.completedAt,
      progress: editing.progress,
      sortOrder: editing.sortOrder,
      isPublished: editing.isPublished,
    }

    const res = await fetch(
      editing.id ? `/api/admin/ai-milestones/${editing.id}` : '/api/admin/ai-milestones',
      {
        method: editing.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    )

    setSaving(false)

    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      setError(data.error ?? 'That could not be saved.')
      return
    }

    setEditing(null)
    router.refresh()
  }

  const togglePublished = async (milestone: AdminMilestone) => {
    setBusyId(milestone.id)
    await fetch(`/api/admin/ai-milestones/${milestone.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isPublished: !milestone.isPublished }),
    })
    setBusyId(null)
    router.refresh()
  }

  const remove = async (milestone: AdminMilestone) => {
    if (!window.confirm(`Delete “${milestone.title}”? This cannot be undone.`)) return
    setBusyId(milestone.id)
    await fetch(`/api/admin/ai-milestones/${milestone.id}`, { method: 'DELETE' })
    setBusyId(null)
    router.refresh()
  }

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button
          onClick={() => setEditing(blank())}
          className="inline-flex items-center gap-2 rounded-xl bg-mv-plum px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-mv-plum-soft"
        >
          <Plus className="h-4 w-4" /> New milestone
        </button>
      </div>

      {milestones.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 py-16 text-center">
          <p className="text-sm text-slate-500">No milestones yet.</p>
          <p className="mt-1 text-xs text-slate-500">
            Published milestones appear on the investor page at chatrestore.&lt;host&gt;/milestones.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {milestones.map((milestone) => (
            <li key={milestone.id} className="flex flex-col gap-4 p-5 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-slate-900">{milestone.title}</p>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-semibold ${
                      STATUS_STYLE[milestone.status]
                    }`}
                  >
                    {milestone.status.replace('_', ' ')}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                    {milestone.period}
                  </span>
                  {!milestone.isPublished && (
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-semibold text-white">
                      Draft
                    </span>
                  )}
                </div>

                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
                  {milestone.summary}
                </p>

                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  {milestone.targetDate && <span>Target {toDateInput(milestone.targetDate)}</span>}
                  {milestone.completedAt && (
                    <span>Shipped {toDateInput(milestone.completedAt)}</span>
                  )}
                  {milestone.status === 'IN_PROGRESS' && <span>{milestone.progress}% done</span>}
                  <span>Order {milestone.sortOrder}</span>
                </div>
              </div>

              <div className="flex shrink-0 gap-2">
                <button
                  onClick={() => togglePublished(milestone)}
                  disabled={busyId === milestone.id}
                  title={milestone.isPublished ? 'Unpublish' : 'Publish'}
                  className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  {busyId === milestone.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : milestone.isPublished ? (
                    <Eye className="h-4 w-4" />
                  ) : (
                    <EyeOff className="h-4 w-4" />
                  )}
                </button>
                <button
                  onClick={() => setEditing(milestone)}
                  title="Edit"
                  className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  onClick={() => remove(milestone)}
                  disabled={busyId === milestone.id}
                  title="Delete"
                  className="rounded-lg border border-slate-200 p-2 text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* ------------------------------------------------------------ Editor */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4">
          <form
            ref={editorRef}
            onSubmit={save}
            role="dialog"
            aria-modal="true"
            aria-labelledby="milestone-editor-title"
            className="my-8 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="milestone-editor-title" className="text-lg font-bold text-slate-900">
                {editing.id ? 'Edit milestone' : 'New milestone'}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
            )}

            <div className="mt-5 space-y-4">
              <Field label="Title">
                <input
                  required
                  maxLength={200}
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  className={inputClass}
                />
              </Field>

              <Field label="Summary" hint="Shown on the investor page under the title.">
                <textarea
                  required
                  rows={3}
                  maxLength={2000}
                  value={editing.summary}
                  onChange={(e) => setEditing({ ...editing, summary: e.target.value })}
                  className={inputClass}
                />
              </Field>

              <Field label="Detail" hint="Optional second paragraph.">
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={editing.detail ?? ''}
                  onChange={(e) => setEditing({ ...editing, detail: e.target.value })}
                  className={inputClass}
                />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Period" hint="Column heading, e.g. Q3 2026.">
                  <input
                    required
                    maxLength={60}
                    value={editing.period}
                    onChange={(e) => setEditing({ ...editing, period: e.target.value })}
                    className={inputClass}
                  />
                </Field>

                <Field label="Status">
                  <select
                    value={editing.status}
                    onChange={(e) =>
                      setEditing({ ...editing, status: e.target.value as AdminMilestone['status'] })
                    }
                    className={inputClass}
                  >
                    {STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Target date">
                  <input
                    type="date"
                    value={toDateInput(editing.targetDate)}
                    onChange={(e) =>
                      setEditing({ ...editing, targetDate: fromDateInput(e.target.value) })
                    }
                    className={inputClass}
                  />
                </Field>

                <Field label="Completed on">
                  <input
                    type="date"
                    value={toDateInput(editing.completedAt)}
                    onChange={(e) =>
                      setEditing({ ...editing, completedAt: fromDateInput(e.target.value) })
                    }
                    className={inputClass}
                  />
                </Field>

                <Field label="Progress %" hint="Only shown while In progress.">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editing.progress}
                    onChange={(e) =>
                      setEditing({ ...editing, progress: Number(e.target.value) || 0 })
                    }
                    className={inputClass}
                  />
                </Field>

                <Field label="Sort order" hint="Lower sorts first within a period.">
                  <input
                    type="number"
                    min={0}
                    max={9999}
                    value={editing.sortOrder}
                    onChange={(e) =>
                      setEditing({ ...editing, sortOrder: Number(e.target.value) || 0 })
                    }
                    className={inputClass}
                  />
                </Field>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={editing.isPublished}
                  onChange={(e) => setEditing({ ...editing, isPublished: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Publish to the investor milestones page
              </label>
            </div>

            <div className="mt-7 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-mv-plum px-5 py-2.5 text-sm font-semibold text-white hover:bg-mv-plum-soft disabled:opacity-50"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editing.id ? 'Save changes' : 'Create milestone'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

const inputClass =
  'w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-mv-rose/50 focus:outline-none focus:ring-2 focus:ring-mv-rose/30'

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}
