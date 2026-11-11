'use client'

import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/use-toast'

/**
 * Hands individual /admin pages to one staff member or ambassador, from a row
 * of the staff or ambassador list.
 *
 * The server decides everything about eligibility. GET returns only the pages
 * this person may be offered, so nothing here re-derives the portal filter: a
 * second copy of that rule would drift from the one PUT enforces. `portal` only
 * words the copy.
 *
 * No name is rendered or requested. The admin finds the person by exact email
 * search on the list, and a name is revealed only by that list's own recorded
 * control; this panel works from the id alone.
 */

interface OfferedPage {
  key: string
  label: string
  description: string
}

type Load =
  | { state: 'loading' }
  | { state: 'failed'; message: string }
  | { state: 'ready'; pages: OfferedPage[]; granted: string[] }

const PORTAL_NOUN = { STAFF: 'staff', VOLUNTEER: 'ambassador' } as const

/** The API's own sentence when it sent one: its refusals are written for a person. */
async function errorFrom(res: Response): Promise<string> {
  const body = await res.json().catch(() => null)
  return typeof body?.error === 'string' && body.error ? body.error : `The request failed (${res.status}).`
}

export function AssignedPages({ userId, portal }: { userId: string; portal: 'STAFF' | 'VOLUNTEER' }) {
  const { toast } = useToast()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [editing, setEditing] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [alert, setAlert] = useState<string | null>(null)

  /** Reads the server's current view and resets the ticks to it. */
  const reload = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/page-grants?userId=${encodeURIComponent(userId)}`)
      if (!res.ok) {
        setLoad({ state: 'failed', message: await errorFrom(res) })
        return
      }
      const data = await res.json()
      const pages: OfferedPage[] = data.pages ?? []
      const granted: string[] = data.granted ?? []
      setLoad({ state: 'ready', pages, granted })
      setSelected(granted)
    } catch {
      setLoad({ state: 'failed', message: 'Could not load this person’s pages.' })
    }
  }, [userId])

  useEffect(() => {
    reload()
  }, [reload])

  if (load.state === 'loading') return <span className="text-sm text-gray-500">Loading…</span>
  if (load.state === 'failed') return <span className="text-sm text-red-600">{load.message}</span>

  const { pages, granted } = load
  const labelFor = (key: string) => pages.find((p) => p.key === key)?.label ?? key
  // `granted` is read independently of `pages`, so it can hold keys with no page
  // to offer: unwired, for the other portal, or left from a role change. Dropping
  // them from the form would revoke them on save without anyone having seen them.
  const stale = granted.filter((key) => !pages.some((p) => p.key === key))
  const adding = selected.filter((key) => !granted.includes(key))
  const removing = granted.filter((key) => !selected.includes(key))
  const changed = adding.length > 0 || removing.length > 0
  const nothingToEdit = pages.length === 0 && stale.length === 0
  const noun = PORTAL_NOUN[portal]

  const toggle = (key: string) =>
    setSelected((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]))

  const save = async () => {
    setSaving(true)
    setAlert(null)
    try {
      // The whole intended set, not the difference: the server replaces what is
      // held with exactly this, so an omitted key is a revocation.
      const res = await fetch('/api/admin/page-grants', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, pageKeys: selected }),
      })
      if (res.status === 409) {
        // Lost a race with another admin. Resending would overwrite their change
        // with a decision made against stale data, so show the new state and let
        // the admin decide again.
        await reload()
        setAlert(
          'Someone else changed this person’s pages while you were editing. The list has been reloaded; look again before saving.'
        )
        return
      }
      if (!res.ok) {
        // Kept open with the ticks as they were, so the admin can see what the
        // server refused.
        setAlert(await errorFrom(res))
        return
      }
      await reload()
      setEditing(false)
      toast({ title: 'Pages updated' })
    } catch {
      setAlert('Could not reach the server. Nothing was changed.')
    } finally {
      setSaving(false)
    }
  }

  const cancel = () => {
    setSelected(granted)
    setAlert(null)
    setEditing(false)
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {granted.length === 0 ? (
          <span className="text-sm text-gray-500">No pages assigned</span>
        ) : (
          granted.map((key) =>
            stale.includes(key) ? (
              <Badge key={key} variant="warning" title="Granted, but no longer a page this person can be offered">
                {key}
              </Badge>
            ) : (
              <Badge key={key} variant="secondary">
                {labelFor(key)}
              </Badge>
            )
          )
        )}
        {!editing && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Edit pages
          </Button>
        )}
      </div>

      {editing && (
        <div className="rounded-md border p-3 space-y-3 max-w-md">
          {nothingToEdit ? (
            <p className="text-sm text-gray-600">
              No pages can be offered to this person. Their account may not be active, may not be a {noun} account, or
              no {noun} page is ready to be granted yet.
            </p>
          ) : (
            <>
              {pages.length === 0 && (
                <p className="text-sm text-gray-600">
                  No pages can be offered to this person. What they hold is listed below and can be removed.
                </p>
              )}
              {pages.map((page) => (
                <label key={page.key} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={selected.includes(page.key)}
                    onChange={() => toggle(page.key)}
                  />
                  <span>
                    <span className="font-medium">{page.label}</span>
                    <span className="block text-gray-500">{page.description}</span>
                  </span>
                </label>
              ))}
              {stale.map((key) => (
                <label
                  key={key}
                  data-testid={`stale-grant-${key}`}
                  className="flex items-start gap-2 text-sm rounded bg-rose-50 p-2"
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={selected.includes(key)}
                    onChange={() => toggle(key)}
                  />
                  <span>
                    <code className="font-medium">{key}</code>
                    <span className="block text-gray-600">
                      Granted, but no longer a page this person can be offered (not available for their role or account,
                      or not switched on). Untick to remove it; it cannot be granted again from here.
                    </span>
                  </span>
                </label>
              ))}

              <p data-testid="grant-summary" className="text-sm text-gray-700">
                {!changed && 'No changes yet.'}
                {adding.length > 0 && <>Will give access to: {adding.map(labelFor).join(', ')}. </>}
                {removing.length > 0 && <>Will remove access to: {removing.map(labelFor).join(', ')}.</>}
              </p>
            </>
          )}

          {alert && (
            <p role="alert" className="text-sm text-red-600">
              {alert}
            </p>
          )}

          <div className="flex gap-2">
            {!nothingToEdit && (
              <Button size="sm" onClick={save} disabled={!changed || saving}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={cancel} disabled={saving}>
              {nothingToEdit ? 'Close' : 'Cancel'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
