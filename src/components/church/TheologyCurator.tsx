'use client'

/**
 * Curating this congregation's research subjects.
 *
 * This lives in the church portal rather than in ChatRestore on purpose. The
 * people who know which views are really held in a fellowship -- and who can
 * name the lecture, debate or sermon where somebody holds one -- are a
 * congregation's elders and preachers, not a member in a chat window.
 *
 * The screen is shaped by what a brief needs rather than by what the tables
 * look like. A question gathers positions; a position is not finished until it
 * names somebody who holds it, in a work a reader can go and check, and says
 * what they argue from. So the position editor puts those two lists side by
 * side and says plainly when one is empty, because an uncurated position is
 * what makes a brief look thinner than the subject really is.
 *
 * Two rules the form enforces rather than explains:
 *
 *   A scripture entry carries no typed text. Its wording comes from the verse
 *   corpus at read time, so the field is simply not offered -- there is
 *   nowhere for a mis-remembered verse to be typed.
 *
 *   A reference the corpus cannot vouch for comes back named. The save still
 *   succeeds for an argument, because somebody's reasoning survives a mistyped
 *   reference, but the curator is told which one failed while they are still
 *   looking at it.
 */

import React, { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Loader2, Plus, Trash2, ChevronDown, ChevronRight, AlertTriangle } from 'lucide-react'

type Band = 'TENANT' | 'SHARED_RESEARCH' | 'PUBLIC'
type Status = 'DRAFT' | 'PUBLISHED' | 'RETIRED'
type EvidenceKind = 'SCRIPTURE' | 'INTERPRETATION' | 'INFERENCE' | 'LEXICAL' | 'TRADITION'

export interface CuratedQuestionRow {
  id: string
  slug: string
  title: string
  summary: string | null
  visibility: Band
  status: Status
  anchorCitations: string[]
  sharedConvictions: string[]
  openDisagreements: string[]
  positionCount: number
  updatedAt: string
}

interface SourceOption {
  id: string
  title: string
  author: string
  kind: string
  organisationName: string | null
  isOwnChurch: boolean
}

interface TraditionOption {
  id: string
  name: string
  family: string | null
}

interface HolderRow {
  id: string
  holderName: string
  holderRole: string | null
  stanceNote: string | null
  excerpt: string | null
  excerptLocator: string | null
  source: { id: string; title: string; author: string; kind: string }
}

interface EvidenceRow {
  id: string
  kind: EvidenceKind
  citations: string[]
  argument: string
  citationsVerifiedAt: string | null
  holderId: string | null
}

interface PositionRow {
  id: string
  slug: string
  label: string
  claim: string
  summary: string | null
  sortOrder: number
  tradition: { id: string; name: string } | null
  holders: HolderRow[]
  evidence: EvidenceRow[]
}

interface QuestionDetail extends Omit<CuratedQuestionRow, 'positionCount' | 'updatedAt'> {
  positions: PositionRow[]
}

const BANDS: Array<{ value: Band; label: string }> = [
  { value: 'TENANT', label: 'Our members only' },
  { value: 'SHARED_RESEARCH', label: 'Shared for research' },
  { value: 'PUBLIC', label: 'Public' },
]

const STATUSES: Array<{ value: Status; label: string }> = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'RETIRED', label: 'Retired' },
]

const EVIDENCE_KINDS: Array<{ value: EvidenceKind; label: string }> = [
  { value: 'SCRIPTURE', label: 'Scripture (the verse itself)' },
  { value: 'INTERPRETATION', label: 'Interpretation (a reading of a passage)' },
  { value: 'INFERENCE', label: 'Inference (from several passages)' },
  { value: 'LEXICAL', label: 'Lexical (the original language)' },
  { value: 'TRADITION', label: 'Tradition or historic practice' },
]

/** Splits a textarea of one-per-line entries. */
function lines(value: string): string[] {
  return value
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

/** Splits a comma or newline separated citation list. */
function citationList(value: string): string[] {
  return value
    .split(/[\n,;]+/)
    .map((c) => c.trim())
    .filter(Boolean)
}

export function TheologyCurator({
  churchId,
  initialQuestions = [],
}: {
  churchId: string
  initialQuestions?: CuratedQuestionRow[]
}) {
  const [questions, setQuestions] = useState<CuratedQuestionRow[]>(initialQuestions)
  const [openId, setOpenId] = useState<string | null>(null)
  const [detail, setDetail] = useState<QuestionDetail | null>(null)
  const [options, setOptions] = useState<{ sources: SourceOption[]; traditions: TraditionOption[] }>(
    { sources: [], traditions: [] }
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const base = `/api/church/${churchId}/theology`

  const call = useCallback(
    async (path: string, init?: RequestInit): Promise<Record<string, unknown> | null> => {
      setBusy(true)
      setError(null)
      try {
        const res = await fetch(path, {
          ...init,
          headers: init?.body ? { 'content-type': 'application/json' } : undefined,
        })
        const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
        if (!res.ok) {
          setError(typeof body.error === 'string' ? body.error : 'That could not be saved.')
          return null
        }
        return body
      } catch {
        setError('That could not be saved. Check your connection and try again.')
        return null
      } finally {
        setBusy(false)
      }
    },
    []
  )

  const refreshList = useCallback(async () => {
    const body = await call(`${base}/questions`)
    if (body) setQuestions((body.questions as CuratedQuestionRow[]) ?? [])
  }, [base, call])

  const openQuestion = useCallback(
    async (id: string) => {
      if (openId === id) {
        setOpenId(null)
        setDetail(null)
        return
      }
      setOpenId(id)
      setDetail(null)
      const body = await call(`${base}/questions/${id}`)
      if (body) setDetail(body.question as QuestionDetail)
    },
    [base, call, openId]
  )

  const reloadDetail = useCallback(async () => {
    if (!openId) return
    const body = await call(`${base}/questions/${openId}`)
    if (body) setDetail(body.question as QuestionDetail)
    await refreshList()
  }, [base, call, openId, refreshList])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(`${base}/curation-options`)
        if (!res.ok) return
        const body = (await res.json()) as { sources: SourceOption[]; traditions: TraditionOption[] }
        if (!cancelled) setOptions({ sources: body.sources ?? [], traditions: body.traditions ?? [] })
      } catch {
        // The pickers degrade to empty. The screen still works for everything
        // that does not need a source.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [base])

  /** Reports rejected citations rather than letting them vanish. */
  const reportRejects = useCallback((body: Record<string, unknown> | null) => {
    const rejected = Array.isArray(body?.rejectedCitations)
      ? (body!.rejectedCitations as string[])
      : []
    setNotice(
      rejected.length > 0
        ? `Saved. These references are not in the verse corpus and were left out: ${rejected.join(', ')}.`
        : 'Saved.'
    )
  }, [])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base text-slate-800">Research subjects</CardTitle>
        <CardDescription>
          Subjects your congregation has studied, with the positions people actually hold, who
          holds them, and what each argues from. Your members see these when they compare sources,
          and ChatRestore answers from them rather than from its own recollection.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div aria-live="polite" className="space-y-2">
          {error ? (
            <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
              {notice}
            </p>
          ) : null}
        </div>

        {questions.length === 0 ? (
          <p className="text-sm text-slate-600">
            Nothing curated yet. A subject is worth adding here when your people ask about it and
            the honest answer is &ldquo;faithful people read this differently&rdquo;.
          </p>
        ) : (
          <ul className="space-y-2">
            {questions.map((question) => (
              <li key={question.id} className="rounded-md border border-slate-200">
                <button
                  type="button"
                  onClick={() => void openQuestion(question.id)}
                  aria-expanded={openId === question.id}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-slate-50"
                >
                  {openId === question.id ? (
                    <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span className="flex-1">
                    <span className="block text-sm font-medium text-slate-900">
                      {question.title}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge variant={question.status === 'PUBLISHED' ? 'success' : 'outline'}>
                        {STATUSES.find((s) => s.value === question.status)?.label ?? question.status}
                      </Badge>
                      <Badge variant="secondary">
                        {BANDS.find((b) => b.value === question.visibility)?.label ??
                          question.visibility}
                      </Badge>
                      <span className="text-xs text-slate-500">
                        {question.positionCount === 1
                          ? '1 position'
                          : `${question.positionCount} positions`}
                      </span>
                      {question.positionCount < 2 ? (
                        <span className="inline-flex items-center gap-1 text-xs text-amber-700">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          One position is not a comparison
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>

                {openId === question.id ? (
                  detail ? (
                    <QuestionEditor
                      detail={detail}
                      options={options}
                      busy={busy}
                      base={base}
                      call={call}
                      onChanged={reloadDetail}
                      onDeleted={async () => {
                        setOpenId(null)
                        setDetail(null)
                        await refreshList()
                      }}
                      onRejects={reportRejects}
                    />
                  ) : (
                    <p className="px-3 py-3 text-sm text-slate-500">
                      <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Loading
                    </p>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {creating ? (
          <QuestionForm
            busy={busy}
            onCancel={() => setCreating(false)}
            onSubmit={async (payload) => {
              const body = await call(`${base}/questions`, {
                method: 'POST',
                body: JSON.stringify(payload),
              })
              if (body) {
                reportRejects(body)
                setCreating(false)
                await refreshList()
              }
            }}
          />
        ) : (
          <Button type="button" variant="outline" onClick={() => setCreating(true)} disabled={busy}>
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Add a subject
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

interface QuestionPayload {
  title: string
  summary: string
  visibility: Band
  status: Status
  anchorCitations: string[]
  sharedConvictions: string[]
  openDisagreements: string[]
}

function QuestionForm({
  initial,
  busy,
  onCancel,
  onSubmit,
}: {
  initial?: Partial<QuestionPayload>
  busy: boolean
  onCancel: () => void
  onSubmit: (payload: QuestionPayload) => void | Promise<void>
}) {
  const id = React.useId()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [summary, setSummary] = useState(initial?.summary ?? '')
  const [visibility, setVisibility] = useState<Band>(initial?.visibility ?? 'TENANT')
  const [status, setStatus] = useState<Status>(initial?.status ?? 'DRAFT')
  const [anchors, setAnchors] = useState((initial?.anchorCitations ?? []).join(', '))
  const [shared, setShared] = useState((initial?.sharedConvictions ?? []).join('\n'))
  const [open, setOpen] = useState((initial?.openDisagreements ?? []).join('\n'))

  return (
    <form
      className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        void onSubmit({
          title: title.trim(),
          summary: summary.trim(),
          visibility,
          status,
          anchorCitations: citationList(anchors),
          sharedConvictions: lines(shared),
          openDisagreements: lines(open),
        })
      }}
    >
      <div>
        <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-800">
          The question
        </label>
        <input
          id={`${id}-title`}
          value={title}
          maxLength={300}
          required
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What is the biblical position on divorce and remarriage?"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
      </div>

      <div>
        <label htmlFor={`${id}-summary`} className="block text-sm font-medium text-slate-800">
          Why it is disputed
        </label>
        <textarea
          id={`${id}-summary`}
          value={summary}
          maxLength={4000}
          rows={2}
          onChange={(e) => setSummary(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-visibility`} className="block text-sm font-medium text-slate-800">
            Who may read it
          </label>
          <select
            id={`${id}-visibility`}
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as Band)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            {BANDS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-status`} className="block text-sm font-medium text-slate-800">
            Status
          </label>
          <select
            id={`${id}-status`}
            value={status}
            onChange={(e) => setStatus(e.target.value as Status)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            A draft is invisible to your members. Publish it once the positions are in.
          </p>
        </div>
      </div>

      <div>
        <label htmlFor={`${id}-anchors`} className="block text-sm font-medium text-slate-800">
          The passages it turns on
        </label>
        <input
          id={`${id}-anchors`}
          value={anchors}
          onChange={(e) => setAnchors(e.target.value)}
          placeholder="Matthew 19:9, Mark 10:11, 1 Corinthians 7:15"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <p className="mt-1 text-xs text-slate-500">
          Checked against the verse corpus when you save. Anything it cannot vouch for is left out
          and named back to you.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-shared`} className="block text-sm font-medium text-slate-800">
            Held in common, one per line
          </label>
          <textarea
            id={`${id}-shared`}
            value={shared}
            rows={3}
            onChange={(e) => setShared(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor={`${id}-open`} className="block text-sm font-medium text-slate-800">
            Genuinely open, one per line
          </label>
          <textarea
            id={`${id}-open`}
            value={open}
            rows={3}
            onChange={(e) => setOpen(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </div>
      <p className="text-xs text-slate-500">
        These two are shown to readers as your judgement, signed with your name &mdash; not as
        something the system worked out. Leave them empty rather than guessing.
      </p>

      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !title.trim()}>
          Save
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function QuestionEditor({
  detail,
  options,
  busy,
  base,
  call,
  onChanged,
  onDeleted,
  onRejects,
}: {
  detail: QuestionDetail
  options: { sources: SourceOption[]; traditions: TraditionOption[] }
  busy: boolean
  base: string
  call: (path: string, init?: RequestInit) => Promise<Record<string, unknown> | null>
  onChanged: () => void | Promise<void>
  onDeleted: () => void | Promise<void>
  onRejects: (body: Record<string, unknown> | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [addingPosition, setAddingPosition] = useState(false)

  return (
    <div className="space-y-4 border-t border-slate-200 px-3 py-3">
      {editing ? (
        <QuestionForm
          // Mapped rather than spread: the row carries null for an empty
          // summary and the form wants a string, and a `null` reaching a
          // controlled input makes React warn and the field uneditable.
          initial={{
            title: detail.title,
            summary: detail.summary ?? '',
            visibility: detail.visibility,
            status: detail.status,
            anchorCitations: detail.anchorCitations,
            sharedConvictions: detail.sharedConvictions,
            openDisagreements: detail.openDisagreements,
          }}
          busy={busy}
          onCancel={() => setEditing(false)}
          onSubmit={async (payload) => {
            const body = await call(`${base}/questions/${detail.id}`, {
              method: 'PATCH',
              body: JSON.stringify(payload),
            })
            if (body) {
              onRejects(body)
              setEditing(false)
              await onChanged()
            }
          }}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setEditing(true)} disabled={busy}>
            Edit subject
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={async () => {
              if (
                !window.confirm(
                  'Delete this subject? Its positions, attributions and arguments go with it.'
                )
              ) {
                return
              }
              const body = await call(`${base}/questions/${detail.id}`, { method: 'DELETE' })
              if (body) await onDeleted()
            }}
          >
            <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
            Delete subject
          </Button>
        </div>
      )}

      {detail.positions.length === 0 ? (
        <p className="text-sm text-slate-600">
          No positions yet. A subject with none is not a comparison &mdash; it is a title.
        </p>
      ) : (
        <ul className="space-y-3">
          {detail.positions.map((position) => (
            <PositionEditor
              key={position.id}
              position={position}
              options={options}
              busy={busy}
              base={`${base}/questions/${detail.id}/positions/${position.id}`}
              call={call}
              onChanged={onChanged}
              onRejects={onRejects}
            />
          ))}
        </ul>
      )}

      {addingPosition ? (
        <PositionForm
          options={options}
          busy={busy}
          onCancel={() => setAddingPosition(false)}
          onSubmit={async (payload) => {
            const body = await call(`${base}/questions/${detail.id}/positions`, {
              method: 'POST',
              body: JSON.stringify(payload),
            })
            if (body) {
              setAddingPosition(false)
              await onChanged()
            }
          }}
        />
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={() => setAddingPosition(true)}
          disabled={busy}
        >
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Add a position
        </Button>
      )}
    </div>
  )
}

interface PositionPayload {
  label: string
  claim: string
  summary: string
  traditionId: string | null
}

function PositionForm({
  initial,
  options,
  busy,
  onCancel,
  onSubmit,
}: {
  initial?: Partial<PositionPayload>
  options: { traditions: TraditionOption[] }
  busy: boolean
  onCancel: () => void
  onSubmit: (payload: PositionPayload) => void | Promise<void>
}) {
  const id = React.useId()
  const [label, setLabel] = useState(initial?.label ?? '')
  const [claim, setClaim] = useState(initial?.claim ?? '')
  const [summary, setSummary] = useState(initial?.summary ?? '')
  const [traditionId, setTraditionId] = useState(initial?.traditionId ?? '')

  return (
    <form
      className="space-y-3 rounded-md border border-slate-200 bg-white p-3"
      onSubmit={(e) => {
        e.preventDefault()
        void onSubmit({
          label: label.trim(),
          claim: claim.trim(),
          summary: summary.trim(),
          traditionId: traditionId || null,
        })
      }}
    >
      <div>
        <label htmlFor={`${id}-label`} className="block text-sm font-medium text-slate-800">
          What this position is called
        </label>
        <input
          id={`${id}-label`}
          value={label}
          maxLength={200}
          required
          onChange={(e) => setLabel(e.target.value)}
          placeholder="The exception clause permits remarriage"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label htmlFor={`${id}-claim`} className="block text-sm font-medium text-slate-800">
          The claim, in one sentence
        </label>
        <textarea
          id={`${id}-claim`}
          value={claim}
          rows={2}
          required
          onChange={(e) => setClaim(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <p className="mt-1 text-xs text-slate-500">
          Write it as its holders would state it, not as an opponent would. A brief that describes
          every view but one in language that view rejects is advocacy, not research.
        </p>
      </div>
      <div>
        <label htmlFor={`${id}-summary`} className="block text-sm font-medium text-slate-800">
          Any further explanation
        </label>
        <textarea
          id={`${id}-summary`}
          value={summary}
          rows={2}
          onChange={(e) => setSummary(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label htmlFor={`${id}-tradition`} className="block text-sm font-medium text-slate-800">
          Tradition most associated with it
        </label>
        <select
          id={`${id}-tradition`}
          value={traditionId}
          onChange={(e) => setTraditionId(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">None &mdash; it cuts across traditions</option>
          {options.traditions.map((t) => (
            <option key={t.id} value={t.id}>
              {t.family ? `${t.family}: ${t.name}` : t.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-slate-500">
          &ldquo;None&rdquo; is the honest answer more often than not.
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !label.trim() || !claim.trim()}>
          Save
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function PositionEditor({
  position,
  options,
  busy,
  base,
  call,
  onChanged,
  onRejects,
}: {
  position: PositionRow
  options: { sources: SourceOption[]; traditions: TraditionOption[] }
  busy: boolean
  base: string
  call: (path: string, init?: RequestInit) => Promise<Record<string, unknown> | null>
  onChanged: () => void | Promise<void>
  onRejects: (body: Record<string, unknown> | null) => void
}) {
  const [addingHolder, setAddingHolder] = useState(false)
  const [addingEvidence, setAddingEvidence] = useState(false)

  return (
    <li className="rounded-md border border-slate-200 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex-1">
          <p className="text-sm font-medium text-slate-900">{position.label}</p>
          <p className="text-sm text-slate-700">{position.claim}</p>
          {position.tradition ? (
            <Badge variant="outline" className="mt-1">
              {position.tradition.name}
            </Badge>
          ) : null}
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm('Delete this position, with its attributions and arguments?')) return
            const body = await call(base, { method: 'DELETE' })
            if (body) await onChanged()
          }}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">Delete position</span>
        </Button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Who holds it
          </h5>
          {position.holders.length === 0 ? (
            <p className="mt-1 text-sm text-amber-700">
              Nobody named yet. Until somebody is, a brief lists this position and says it cannot
              show anyone holding it.
            </p>
          ) : (
            <ul className="mt-1 space-y-1.5">
              {position.holders.map((holder) => (
                <li key={holder.id} className="flex items-start justify-between gap-2 text-sm">
                  <span>
                    <span className="font-medium text-slate-800">{holder.holderName}</span>
                    {holder.holderRole ? (
                      <span className="text-slate-500">, {holder.holderRole}</span>
                    ) : null}
                    <span className="block text-xs text-slate-500">
                      {holder.source.title} &mdash; {holder.source.author}
                    </span>
                    {holder.stanceNote ? (
                      <span className="block text-xs text-slate-500">{holder.stanceNote}</span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-xs text-rose-700 underline disabled:opacity-50"
                    onClick={async () => {
                      const body = await call(`${base}/holders/${holder.id}`, { method: 'DELETE' })
                      if (body) await onChanged()
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}

          {addingHolder ? (
            <HolderForm
              options={options}
              busy={busy}
              onCancel={() => setAddingHolder(false)}
              onSubmit={async (payload) => {
                const body = await call(`${base}/holders`, {
                  method: 'POST',
                  body: JSON.stringify(payload),
                })
                if (body) {
                  setAddingHolder(false)
                  await onChanged()
                }
              }}
            />
          ) : (
            <button
              type="button"
              disabled={busy}
              className="mt-2 text-sm text-plum-800 underline disabled:opacity-50"
              onClick={() => setAddingHolder(true)}
            >
              Name somebody who holds it
            </button>
          )}
        </div>

        <div>
          <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            What they argue from
          </h5>
          {position.evidence.length === 0 ? (
            <p className="mt-1 text-sm text-slate-600">No arguments recorded.</p>
          ) : (
            <ul className="mt-1 space-y-1.5">
              {position.evidence.map((evidence) => (
                <li key={evidence.id} className="flex items-start justify-between gap-2 text-sm">
                  <span>
                    <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {EVIDENCE_KINDS.find((k) => k.value === evidence.kind)?.label ?? evidence.kind}
                    </span>
                    {evidence.citations.length > 0 ? (
                      <span className="block text-xs text-slate-500">
                        {evidence.citations.join(', ')}
                      </span>
                    ) : null}
                    {evidence.kind === 'SCRIPTURE' ? (
                      <span className="block text-xs italic text-slate-500">
                        Wording comes from the verse corpus.
                      </span>
                    ) : (
                      <span className="block text-slate-700">{evidence.argument}</span>
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-xs text-rose-700 underline disabled:opacity-50"
                    onClick={async () => {
                      const body = await call(`${base}/evidence/${evidence.id}`, {
                        method: 'DELETE',
                      })
                      if (body) await onChanged()
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}

          {addingEvidence ? (
            <EvidenceForm
              holders={position.holders}
              busy={busy}
              onCancel={() => setAddingEvidence(false)}
              onSubmit={async (payload) => {
                const body = await call(`${base}/evidence`, {
                  method: 'POST',
                  body: JSON.stringify(payload),
                })
                if (body) {
                  onRejects(body)
                  setAddingEvidence(false)
                  await onChanged()
                }
              }}
            />
          ) : (
            <button
              type="button"
              disabled={busy}
              className="mt-2 text-sm text-plum-800 underline disabled:opacity-50"
              onClick={() => setAddingEvidence(true)}
            >
              Add an argument
            </button>
          )}
        </div>
      </div>
    </li>
  )
}

function HolderForm({
  options,
  busy,
  onCancel,
  onSubmit,
}: {
  options: { sources: SourceOption[] }
  busy: boolean
  onCancel: () => void
  onSubmit: (payload: Record<string, unknown>) => void | Promise<void>
}) {
  const id = React.useId()
  const [sourceId, setSourceId] = useState('')
  const [holderName, setHolderName] = useState('')
  const [holderRole, setHolderRole] = useState('')
  const [stanceNote, setStanceNote] = useState('')
  const [excerpt, setExcerpt] = useState('')
  const [excerptLocator, setExcerptLocator] = useState('')

  return (
    <form
      className="mt-2 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2"
      onSubmit={(e) => {
        e.preventDefault()
        void onSubmit({
          sourceId,
          holderName: holderName.trim(),
          holderRole: holderRole.trim() || null,
          stanceNote: stanceNote.trim() || null,
          excerpt: excerpt.trim() || null,
          excerptLocator: excerptLocator.trim() || null,
        })
      }}
    >
      <div>
        <label htmlFor={`${id}-source`} className="block text-xs font-medium text-slate-700">
          In which work
        </label>
        <select
          id={`${id}-source`}
          value={sourceId}
          required
          onChange={(e) => setSourceId(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          <option value="">Choose a source</option>
          {options.sources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.title} &mdash; {source.author}
              {source.isOwnChurch ? ' (ours)' : source.organisationName ? ` (${source.organisationName})` : ''}
            </option>
          ))}
        </select>
        {options.sources.length === 0 ? (
          <p className="mt-1 text-xs text-amber-700">
            No citable sources yet. Publish a sermon, or register a lecture or article, before
            attributing a position.
          </p>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-name`} className="block text-xs font-medium text-slate-700">
            Who
          </label>
          <input
            id={`${id}-name`}
            value={holderName}
            required
            maxLength={200}
            onChange={(e) => setHolderName(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor={`${id}-role`} className="block text-xs font-medium text-slate-700">
            Their role
          </label>
          <input
            id={`${id}-role`}
            value={holderRole}
            maxLength={160}
            onChange={(e) => setHolderRole(e.target.value)}
            placeholder="Evangelist, lecturer, author"
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-stance`} className="block text-xs font-medium text-slate-700">
          How firmly, in their own framing
        </label>
        <input
          id={`${id}-stance`}
          value={stanceNote}
          maxLength={300}
          onChange={(e) => setStanceNote(e.target.value)}
          placeholder="Holds it as a permissible reading"
          className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_8rem]">
        <div>
          <label htmlFor={`${id}-excerpt`} className="block text-xs font-medium text-slate-700">
            Where they state it
          </label>
          <textarea
            id={`${id}-excerpt`}
            value={excerpt}
            rows={2}
            onChange={(e) => setExcerpt(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor={`${id}-locator`} className="block text-xs font-medium text-slate-700">
            Find it at
          </label>
          <input
            id={`${id}-locator`}
            value={excerptLocator}
            maxLength={80}
            onChange={(e) => setExcerptLocator(e.target.value)}
            placeholder="p. 142"
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !sourceId || !holderName.trim()}>
          Save
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function EvidenceForm({
  holders,
  busy,
  onCancel,
  onSubmit,
}: {
  holders: HolderRow[]
  busy: boolean
  onCancel: () => void
  onSubmit: (payload: Record<string, unknown>) => void | Promise<void>
}) {
  const id = React.useId()
  const [kind, setKind] = useState<EvidenceKind>('INTERPRETATION')
  const [citations, setCitations] = useState('')
  const [argument, setArgument] = useState('')
  const [holderId, setHolderId] = useState('')

  const isScripture = kind === 'SCRIPTURE'

  return (
    <form
      className="mt-2 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2"
      onSubmit={(e) => {
        e.preventDefault()
        void onSubmit({
          kind,
          citations: citationList(citations),
          argument: isScripture ? '' : argument.trim(),
          holderId: holderId || null,
        })
      }}
    >
      <div>
        <label htmlFor={`${id}-kind`} className="block text-xs font-medium text-slate-700">
          What kind of claim
        </label>
        <select
          id={`${id}-kind`}
          value={kind}
          onChange={(e) => setKind(e.target.value as EvidenceKind)}
          className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          {EVIDENCE_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={`${id}-citations`} className="block text-xs font-medium text-slate-700">
          Passages
        </label>
        <input
          id={`${id}-citations`}
          value={citations}
          required={isScripture}
          onChange={(e) => setCitations(e.target.value)}
          placeholder="Matthew 19:9, Mark 10:11"
          className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        />
      </div>

      {isScripture ? (
        <p className="rounded-md border-l-4 border-l-emerald-600 bg-emerald-50/60 px-2 py-1.5 text-xs text-slate-700">
          A scripture entry carries no typed text. Its wording is served from the verse corpus when
          a reader sees it, so there is nowhere here for a mis-remembered verse to be typed.
        </p>
      ) : (
        <div>
          <label htmlFor={`${id}-argument`} className="block text-xs font-medium text-slate-700">
            The argument, in their terms
          </label>
          <textarea
            id={`${id}-argument`}
            value={argument}
            rows={3}
            required
            maxLength={4000}
            onChange={(e) => setArgument(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </div>
      )}

      {holders.length > 0 ? (
        <div>
          <label htmlFor={`${id}-holder`} className="block text-xs font-medium text-slate-700">
            Whose argument
          </label>
          <select
            id={`${id}-holder`}
            value={holderId}
            onChange={(e) => setHolderId(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          >
            <option value="">Every holder of this position makes it</option>
            {holders.map((holder) => (
              <option key={holder.id} value={holder.id}>
                {holder.holderName}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" disabled={busy || (!isScripture && !argument.trim())}>
          Save
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
