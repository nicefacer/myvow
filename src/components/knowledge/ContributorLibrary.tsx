'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { AlertCircle, Clock, Quote, ShieldCheck } from 'lucide-react'
import { ContributeForm, type CategoryOption } from '@/components/knowledge/ContributeForm'

interface GrantView {
  licenseKind: string
  rightsBasis: string
  attributionText: string
  attributionRequired: boolean
  allowIndexing: boolean
  allowQuotation: boolean
  allowFullTextDisplay: boolean
  allowRedistribution: boolean
  allowModelTraining: boolean
  allowCommercialUse: boolean
  allowDerivatives: boolean
  embargoUntil: string | null
  expiresAt: string | null
  grantedByName: string
  grantedAt: string
}

interface ResourceView {
  id: string
  title: string
  resourceType: string
  sourceType: string
  status: string
  statusLabel: { label: string; detail: string; waitingOn: string }
  issuedOn: string | null
  eventName: string | null
  reviewNote: string | null
  withdrawnAt: string | null
  lastError: string | null
  authors: { id: string; displayName: string; role: string }[]
  categories: { slug: string; label: string }[]
  grant: GrantView | null
  requests: { id: string; kind: string; status: string; requestedAt: string }[]
  scripture: { status: string; total: number } | null
  uses: number
  lastUsedAt: string | null
}

interface AttributionView {
  total: number
  creditLines: { attributedAs: string; count: number; lastSeenAt: string }[]
  bySurface: Record<string, number>
  lastUsedAt: string | null
  note: string
}

const PERMISSION_LABELS: [keyof GrantView, string][] = [
  ['allowIndexing', 'findable'],
  ['allowQuotation', 'quotable'],
  ['allowFullTextDisplay', 'readable in full'],
  ['allowRedistribution', 'downloadable'],
  ['allowCommercialUse', 'usable in paid products'],
  ['allowDerivatives', 'open to translation'],
  ['allowModelTraining', 'usable for training'],
]

/**
 * The contributor's own library.
 *
 * One screen answering the four questions a contributor keeps coming back for,
 * in the order they ask them: where is each item, what did I permit, how has
 * it been credited, and how do I get something fixed or taken out.
 *
 * The attribution panel is loaded on demand rather than with the list, because
 * it is a grouped aggregate per item and most visits are about something else.
 */
export function ContributorLibrary({
  contributorId,
  canGrant,
  canWithdraw,
  categories,
}: {
  contributorId: string
  canGrant: boolean
  canWithdraw: boolean
  categories: CategoryOption[]
}) {
  const [resources, setResources] = useState<ResourceView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [openAttribution, setOpenAttribution] = useState<string | null>(null)
  const [attribution, setAttribution] = useState<Record<string, AttributionView>>({})
  const [requestFor, setRequestFor] = useState<{ id: string; kind: string } | null>(null)
  const [requestBody, setRequestBody] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/knowledge/contributors/${contributorId}/resources`)
      const payload = (await res.json().catch(() => null)) as
        | { resources?: ResourceView[]; error?: string }
        | null
      if (!res.ok || !payload?.resources) {
        setError(payload?.error ?? 'Your library could not be loaded.')
        return
      }
      setResources(payload.resources)
      setError(null)
    } catch {
      setError('Your library could not be loaded. Check your connection.')
    }
  }, [contributorId])

  useEffect(() => {
    void load()
  }, [load])

  async function submitForReview(resourceId: string) {
    const res = await fetch(
      `/api/knowledge/contributors/${contributorId}/resources/${resourceId}/submit`,
      { method: 'POST' }
    )
    const payload = (await res.json().catch(() => null)) as { error?: string; message?: string } | null
    setNotice(payload?.message ?? payload?.error ?? null)
    await load()
  }

  async function showAttribution(resourceId: string) {
    setOpenAttribution(resourceId === openAttribution ? null : resourceId)
    if (attribution[resourceId]) return
    const res = await fetch(
      `/api/knowledge/contributors/${contributorId}/resources/${resourceId}/attribution`
    )
    const payload = (await res.json().catch(() => null)) as AttributionView | null
    if (payload) setAttribution((prev) => ({ ...prev, [resourceId]: payload }))
  }

  async function sendRequest() {
    if (!requestFor) return
    const res = await fetch(
      `/api/knowledge/contributors/${contributorId}/resources/${requestFor.id}/requests`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: requestFor.kind, body: requestBody }),
      }
    )
    const payload = (await res.json().catch(() => null)) as { error?: string; message?: string } | null
    setNotice(payload?.message ?? payload?.error ?? null)
    setRequestFor(null)
    setRequestBody('')
    await load()
  }

  return (
    <div className="space-y-6">
      {notice && (
        <p role="status" className="rounded-lg border border-plum-200 bg-plum-50 p-3 text-sm text-slate-800">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-2xl text-slate-900">Your material</h2>
        <Button onClick={() => setAdding((a) => !a)} variant={adding ? 'outline' : 'default'}>
          {adding ? 'Close' : 'Contribute something'}
        </Button>
      </div>

      {adding && (
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Contribute an item</CardTitle>
          </CardHeader>
          <CardContent>
            <ContributeForm
              contributorId={contributorId}
              canGrant={canGrant}
              categories={categories}
              onDone={() => void load()}
            />
          </CardContent>
        </Card>
      )}

      {resources === null ? (
        <p className="text-sm text-slate-600">Loading your library...</p>
      ) : resources.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          Nothing yet. Contribute your first item whenever you are ready -- one recording or one
          typed sermon is a perfectly good start.
        </p>
      ) : (
        <ul className="space-y-4">
          {resources.map((resource) => (
            <li key={resource.id} className="rounded-lg border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900">{resource.title}</h3>
                  <p className="text-sm text-slate-600">
                    {resource.authors.map((a) => a.displayName).join(', ') || 'No author named'}
                    {resource.issuedOn ? ` -- ${resource.issuedOn.slice(0, 10)}` : ''}
                    {resource.eventName ? ` -- ${resource.eventName}` : ''}
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-800">
                  {resource.statusLabel.label}
                </span>
              </div>

              <p className="mt-2 flex items-start gap-2 text-sm text-slate-700">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                {resource.statusLabel.detail}
              </p>

              {resource.reviewNote && (
                <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">
                  <span className="font-semibold">From the reviewer: </span>
                  {resource.reviewNote}
                </p>
              )}
              {resource.lastError && (
                <p className="mt-2 rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800">
                  {resource.lastError}
                </p>
              )}

              {resource.grant && (
                <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-700">
                  <ShieldCheck className="h-4 w-4 text-plum-700" aria-hidden="true" />
                  <span className="font-medium">You permitted:</span>
                  {PERMISSION_LABELS.filter(([key]) => resource.grant?.[key]).map(([key, label]) => (
                    <span key={String(key)} className="rounded bg-plum-50 px-2 py-0.5 text-plum-900">
                      {label}
                    </span>
                  ))}
                  {PERMISSION_LABELS.every(([key]) => !resource.grant?.[key]) && (
                    <span className="text-slate-600">nothing yet</span>
                  )}
                  <span className="text-slate-500">
                    -- granted by {resource.grant.grantedByName}
                  </span>
                </p>
              )}

              {resource.grant?.attributionRequired && (
                <p className="mt-1 text-xs text-slate-600">
                  Credited as: <span className="font-medium">{resource.grant.attributionText}</span>
                </p>
              )}

              {resource.categories.length > 0 && (
                <p className="mt-2 text-xs text-slate-600">
                  Filed under: {resource.categories.map((c) => c.label).join(', ')}
                </p>
              )}

              {resource.scripture && resource.scripture.status === 'NEEDS_REVIEW' && (
                <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                  {resource.scripture.total} scripture reference
                  {resource.scripture.total === 1 ? '' : 's'} in the text could not be matched to the
                  World English Bible. Usually a transcription slip. We never change your text -- ask
                  for a correction and tell us what it should say.
                </p>
              )}

              <div className="mt-3 flex flex-wrap gap-2 text-sm">
                {(resource.status === 'DRAFT' || resource.status === 'NEEDS_CHANGES') && (
                  <Button size="sm" onClick={() => void submitForReview(resource.id)}>
                    Submit for review
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => void showAttribution(resource.id)}>
                  <Quote className="mr-1 h-3 w-3" aria-hidden="true" />
                  {resource.uses} use{resource.uses === 1 ? '' : 's'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRequestFor({ id: resource.id, kind: 'CORRECTION' })}
                >
                  Ask for a correction
                </Button>
                {canWithdraw && !resource.withdrawnAt && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setRequestFor({ id: resource.id, kind: 'WITHDRAWAL' })}
                  >
                    Withdraw it
                  </Button>
                )}
              </div>

              {resource.requests.length > 0 && (
                <p className="mt-2 text-xs text-slate-600">
                  Open with us:{' '}
                  {resource.requests
                    .map((r) => `${r.kind.toLowerCase().replace('_', ' ')} (${r.status.toLowerCase()})`)
                    .join(', ')}
                </p>
              )}

              {openAttribution === resource.id && (
                <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
                  {attribution[resource.id] ? (
                    <>
                      <p className="font-medium text-slate-900">
                        Used {attribution[resource.id].total} time
                        {attribution[resource.id].total === 1 ? '' : 's'}
                      </p>
                      {attribution[resource.id].creditLines.length === 0 ? (
                        <p className="mt-1 text-slate-600">
                          Not used yet. When it is, every use appears here with the credit line it
                          carried.
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1">
                          {attribution[resource.id].creditLines.map((line) => (
                            <li key={line.attributedAs} className="text-slate-700">
                              <span className="font-medium">&quot;{line.attributedAs}&quot;</span> --{' '}
                              {line.count} time{line.count === 1 ? '' : 's'}, last on{' '}
                              {line.lastSeenAt.slice(0, 10)}
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="mt-2 text-xs text-slate-600">{attribution[resource.id].note}</p>
                    </>
                  ) : (
                    <p className="text-slate-600">Loading...</p>
                  )}
                </div>
              )}

              {requestFor?.id === resource.id && (
                <div className="mt-3 space-y-2 rounded-md border border-slate-300 p-3">
                  <p className="text-sm font-medium text-slate-900">
                    {requestFor.kind === 'WITHDRAWAL'
                      ? 'Withdraw this material'
                      : 'Ask for a correction'}
                  </p>
                  <p className="text-xs text-slate-600">
                    {requestFor.kind === 'WITHDRAWAL'
                      ? 'We will delete the text, the search index and the file you uploaded, and keep only a record that it was withdrawn. A model already trained on it cannot unlearn, and we will say so honestly rather than imply otherwise.'
                      : 'Tell us what is wrong and what it should say. We never edit your material without being asked.'}
                  </p>
                  <Textarea
                    value={requestBody}
                    onChange={(e) => setRequestBody(e.target.value)}
                    rows={3}
                    maxLength={4000}
                    aria-label="What needs to change"
                  />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void sendRequest()} disabled={!requestBody.trim()}>
                      Send
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setRequestFor(null)}>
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
