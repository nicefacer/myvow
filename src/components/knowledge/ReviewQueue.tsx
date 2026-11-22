'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { AlertCircle } from 'lucide-react'

interface QueueRow {
  resourceId: string
  title: string
  contributorName: string
  contributorKind: string
  contributorStatus: string
  denominationName: string
  resourceType: string
  sourceType: string
  status: string
  authorNames: string[]
  submittedAt: string | null
  grant: {
    licenseKind: string
    rightsBasis: string
    grantedByName: string
    grantedByTitle: string | null
    allowModelTraining: boolean
    allowCommercialUse: boolean
    attributionText: string
  } | null
}

const BASIS_WORDS: Record<string, string> = {
  OWN_WORK: 'their own work',
  WORK_FOR_HIRE: 'produced for them',
  WRITTEN_PERMISSION: "the rights holder's written permission",
  ESTATE_PERMISSION: "the author's estate or family",
  PUBLIC_DOMAIN: 'out of copyright',
  OPEN_LICENSE: 'an open licence',
}

/**
 * The review queue.
 *
 * Every row shows the rights grant beside the title, because the grant is the
 * thing being reviewed. Two fields are called out rather than listed with the
 * rest: training, because it cannot be walked back once a model is trained,
 * and the rights basis, because "it is our own work" and "the estate gave us
 * permission" are different claims carrying different evidence, and the
 * commonest honest mistake in an archive is a congregation believing it holds
 * a visiting preacher's sermon because it owns the tape.
 *
 * A refusal needs a note, and the button says so: the contributor reads it.
 */
export function ReviewQueue() {
  const [rows, setRows] = useState<QueueRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [noteFor, setNoteFor] = useState<{ id: string; decision: string } | null>(null)
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/knowledge/review')
      const payload = (await res.json().catch(() => null)) as
        | { queue?: QueueRow[]; error?: string }
        | null
      if (!res.ok || !payload?.queue) {
        setError(payload?.error ?? 'The queue could not be loaded.')
        return
      }
      setRows(payload.queue)
      setError(null)
    } catch {
      setError('The queue could not be loaded.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function act(resourceId: string, body: Record<string, unknown>) {
    const res = await fetch(`/api/admin/knowledge/review/${resourceId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const payload = (await res.json().catch(() => null)) as
      | { error?: string; status?: string; queuedJob?: string | null }
      | null
    setNotice(
      payload?.error ??
        (payload?.status
          ? `Now ${payload.status}${payload.queuedJob ? `, ${payload.queuedJob.toLowerCase()} queued` : ''}.`
          : null)
    )
    setNoteFor(null)
    setNote('')
    await load()
  }

  if (error) {
    return (
      <p role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {error}
      </p>
    )
  }

  return (
    <div className="space-y-4">
      {notice && (
        <p role="status" className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
          {notice}
        </p>
      )}

      {rows === null ? (
        <p className="text-sm text-slate-600">Loading...</p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          Nothing waiting. Contributed material is only processed after somebody has read it, so an
          empty queue means nothing is being held up.
        </p>
      ) : (
        <ul className="space-y-4">
          {rows.map((row) => (
            <li key={row.resourceId} className="rounded-lg border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900">{row.title}</h3>
                  <p className="text-sm text-slate-600">
                    {row.authorNames.join(', ') || (
                      <span className="font-medium text-amber-800">No author named</span>
                    )}{' '}
                    -- {row.resourceType.toLowerCase().replace('_', ' ')} ({row.sourceType.toLowerCase()})
                  </p>
                  <p className="text-sm text-slate-600">
                    From {row.contributorName} ({row.contributorKind.toLowerCase().replace('_', ' ')},{' '}
                    {row.contributorStatus.toLowerCase()}) -- {row.denominationName}
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-800">
                  {row.status}
                </span>
              </div>

              {row.grant ? (
                <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
                  <p>
                    <span className="font-medium">Granted by</span> {row.grant.grantedByName}
                    {row.grant.grantedByTitle ? `, ${row.grant.grantedByTitle}` : ''}
                  </p>
                  <p>
                    <span className="font-medium">On the footing that it is</span>{' '}
                    {BASIS_WORDS[row.grant.rightsBasis] ?? row.grant.rightsBasis}
                  </p>
                  <p>
                    <span className="font-medium">Licence</span> {row.grant.licenseKind}
                  </p>
                  <p>
                    <span className="font-medium">Credited as</span> {row.grant.attributionText}
                  </p>
                  <p className="mt-1">
                    {row.grant.allowModelTraining ? (
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                        Training permitted -- cannot be undone once trained
                      </span>
                    ) : (
                      <span className="text-xs text-slate-600">Training not permitted</span>
                    )}
                    {row.grant.allowCommercialUse ? null : (
                      <span className="ml-2 text-xs text-slate-600">
                        Free products only
                      </span>
                    )}
                  </p>
                </div>
              ) : (
                <p className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  No live permission grant. Do not accept this.
                </p>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                {row.status === 'SUBMITTED' && (
                  <Button size="sm" variant="outline" onClick={() => void act(row.resourceId, { action: 'claim' })}>
                    Start reviewing
                  </Button>
                )}
                <Button
                  size="sm"
                  disabled={!row.grant || row.authorNames.length === 0}
                  onClick={() => void act(row.resourceId, { action: 'decide', decision: 'ACCEPT' })}
                >
                  Accept and process
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setNoteFor({ id: row.resourceId, decision: 'NEEDS_CHANGES' })}
                >
                  Ask for changes
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setNoteFor({ id: row.resourceId, decision: 'REJECT' })}
                >
                  Refuse
                </Button>
              </div>

              {noteFor?.id === row.resourceId && (
                <div className="mt-3 space-y-2 rounded-md border border-slate-300 p-3">
                  <p className="text-sm font-medium text-slate-900">
                    {noteFor.decision === 'REJECT'
                      ? 'Why can this not be accepted?'
                      : 'What does the contributor need to change?'}
                  </p>
                  <p className="text-xs text-slate-600">
                    The contributor is shown this, word for word. They have handed over something
                    they value.
                  </p>
                  <Textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={3}
                    maxLength={1000}
                    aria-label="Note to the contributor"
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={!note.trim()}
                      onClick={() =>
                        void act(row.resourceId, {
                          action: 'decide',
                          decision: noteFor.decision,
                          note,
                        })
                      }
                    >
                      Send
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setNoteFor(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
