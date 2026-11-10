'use client'

/**
 * The coach's publishing controls, shown in the builder header: submit for
 * review, withdraw, make changes to a published course, unpublish, archive
 * and restore -- whichever apply to the course's state -- plus the live
 * status and any reviewer's note.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useState } from 'react'
import Link from 'next/link'
import { Archive, ArchiveRestore, EyeOff, Globe, Loader2, MessageSquareWarning, Pencil, Send, Undo2, Users } from 'lucide-react'
import type { BuilderClient } from './builder-api'
import type { BuilderCourse } from './types'
import { toast } from '@/components/ui/use-toast'
import { useModalA11y } from '@/hooks/use-modal-a11y'

type Action = 'submit' | 'withdraw' | 'startEditing' | 'unpublish' | 'archive' | 'restore'

const LABEL: Record<Action, string> = {
  submit: 'Submit for review',
  withdraw: 'Withdraw from review',
  startEditing: 'Make changes',
  unpublish: 'Unpublish',
  archive: 'Archive',
  restore: 'Restore',
}

const CONFIRM: Partial<Record<Action, string>> = {
  unpublish: 'Take this course off the marketplace? Students who already enrolled keep access to the version they have.',
  archive: 'Archive this course? It will not be listed or editable until you restore it. Enrolled students keep access.',
}

export function PublishingBar({
  course,
  client,
  readyToSubmit,
  flush,
  onChanged,
}: {
  course: BuilderCourse
  client: BuilderClient
  readyToSubmit: boolean
  flush: () => Promise<void>
  onChanged: () => Promise<unknown>
}) {
  const [busy, setBusy] = useState<Action | null>(null)
  const [confirming, setConfirming] = useState<Action | null>(null)
  const confirmRef = useModalA11y<HTMLDivElement>(confirming !== null, { onClose: () => setConfirming(null) })

  const actions: Action[] =
    course.status === 'DRAFT' || course.status === 'CHANGES_REQUESTED'
      ? ['submit', ...(course.liveReleaseId ? (['unpublish'] as Action[]) : []), 'archive']
      : course.status === 'IN_REVIEW'
        ? ['withdraw']
        : course.status === 'PUBLISHED'
          ? ['startEditing', 'unpublish', 'archive']
          : ['restore']

  async function run(action: Action) {
    setConfirming(null)
    setBusy(action)
    try {
      await flush()
      await client.publishing(action)
      await onChanged()
      toast({
        title:
          action === 'submit'
            ? 'Submitted for review'
            : action === 'startEditing'
              ? 'Editing a new draft -- students keep the published version'
              : `${LABEL[action]}: done`,
      })
    } catch (err) {
      toast({ title: `Could not ${LABEL[action].toLowerCase()}`, description: (err as Error).message, variant: 'destructive' })
    } finally {
      setBusy(null)
    }
  }

  const ICON = { submit: Send, withdraw: Undo2, startEditing: Pencil, unpublish: EyeOff, archive: Archive, restore: ArchiveRestore }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {course.liveReleaseId ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            <Globe className="w-3.5 h-3.5" /> Live{course.visibility === 'UNLISTED' ? ' (unlisted)' : course.visibility === 'PRIVATE' ? ' (private)' : ''}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">Not live</span>
        )}
        {course.liveReleaseId && (
          <Link href={`/coach/provider-dashboard/courses/${course.id}/students`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-mv-plum hover:text-mv-plum">
            <Users className="w-4 h-4" /> Students
          </Link>
        )}
        {actions.map((a) => {
          const Icon = ICON[a]
          const primary = a === 'submit' || a === 'startEditing' || a === 'restore'
          const disabled = busy !== null || (a === 'submit' && !readyToSubmit)
          return (
            <button
              key={a}
              type="button"
              disabled={disabled}
              title={a === 'submit' && !readyToSubmit ? 'Finish the readiness checklist in Course details first' : undefined}
              onClick={() => (CONFIRM[a] ? setConfirming(a) : void run(a))}
              className={
                primary
                  ? 'inline-flex items-center gap-1.5 rounded-lg bg-mv-plum px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40'
                  : 'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-mv-plum hover:text-mv-plum disabled:opacity-40'
              }
            >
              {busy === a ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />} {LABEL[a]}
            </button>
          )
        })}
      </div>

      {course.status === 'CHANGES_REQUESTED' && course.reviewNote && (
        <div className="flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          <MessageSquareWarning className="w-4 h-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">The reviewer asked for changes</p>
            <p className="mt-1 whitespace-pre-wrap">{course.reviewNote}</p>
          </div>
        </div>
      )}
      {course.status === 'IN_REVIEW' && (
        <p className="text-sm text-slate-500">A MyVow reviewer will check the course (with the AI validation it triggered) and approve it or send it back with notes.</p>
      )}

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" aria-hidden="true" onClick={() => setConfirming(null)} />
          <div ref={confirmRef} role="alertdialog" aria-modal="true" aria-labelledby="publishing-confirm" aria-describedby="publishing-confirm-body" className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 id="publishing-confirm" className="text-lg font-bold text-slate-900">
              {LABEL[confirming]}?
            </h2>
            <p id="publishing-confirm-body" className="mt-2 text-sm text-slate-600">{CONFIRM[confirming]}</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirming(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
                Cancel
              </button>
              <button type="button" onClick={() => void run(confirming)} className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white">
                {LABEL[confirming]}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
