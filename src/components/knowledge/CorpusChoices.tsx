'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Library } from 'lucide-react'

interface LibraryChoice {
  denominationId: string
  name: string
  shortName: string | null
  viaChurch: boolean
  inReach: boolean
  chosen: boolean
}

/**
 * Where a member chooses which contributed libraries their assistant may draw
 * on.
 *
 * Shows the three states the resolution actually has rather than a plain
 * checkbox, because "on because your congregation is part of this fellowship"
 * and "on because you asked for it" behave differently later: the first goes
 * away if they leave the church, the second does not. A member who was shown
 * one tick for both would have no way to understand that.
 *
 * Renders nothing at all when no library exists yet, rather than an empty
 * section explaining a feature that cannot be used.
 */
export function CorpusChoices() {
  const [libraries, setLibraries] = useState<LibraryChoice[] | null>(null)
  const [note, setNote] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/knowledge/my-corpus')
      const payload = (await res.json().catch(() => null)) as
        | { libraries?: LibraryChoice[]; note?: string; error?: string }
        | null
      if (!res.ok || !payload?.libraries) {
        setError(payload?.error ?? 'Your library settings could not be loaded.')
        return
      }
      setLibraries(payload.libraries)
      setNote(payload.note ?? '')
      setError(null)
    } catch {
      setError('Your library settings could not be loaded.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function toggle(library: LibraryChoice) {
    setSaving(library.denominationId)
    try {
      const res = await fetch('/api/knowledge/my-corpus', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          denominationId: library.denominationId,
          enabled: !library.inReach,
        }),
      })
      const payload = (await res.json().catch(() => null)) as
        | { libraries?: LibraryChoice[]; error?: string }
        | null
      if (!res.ok || !payload?.libraries) {
        setError(payload?.error ?? 'That change was not saved.')
        return
      }
      setLibraries(payload.libraries)
      setError(null)
    } catch {
      setError('That change was not saved. Check your connection.')
    } finally {
      setSaving(null)
    }
  }

  // Nothing to choose between: say nothing rather than explain an empty list.
  if (libraries !== null && libraries.length === 0) return null

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
        <Library className="h-5 w-5 text-plum-700" aria-hidden="true" />
        Fellowship libraries
      </h2>
      <p className="mt-2 text-sm text-slate-600">
        Congregations, schools, libraries and preachers contribute sermons and teaching to these
        libraries. Turn one on and your companion may quote it when it genuinely helps.
      </p>

      {error && (
        <p
          role="alert"
          className="mt-3 flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      {libraries === null ? (
        <p className="mt-4 text-sm text-slate-600">Loading...</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {libraries.map((library) => (
            <li
              key={library.denominationId}
              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-slate-200 p-3"
            >
              <div>
                <p className="text-sm font-medium text-slate-900">
                  {library.shortName ?? library.name}
                </p>
                <p className="text-xs text-slate-600">
                  {library.inReach && library.viaChurch && !library.chosen
                    ? 'On, because your congregation is part of this fellowship.'
                    : library.inReach
                      ? 'On, because you turned it on.'
                      : library.viaChurch
                        ? 'Off. Your congregation is part of this fellowship, so turning it on is the default.'
                        : 'Off.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void toggle(library)}
                disabled={saving === library.denominationId}
                aria-pressed={library.inReach}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  library.inReach
                    ? 'border border-slate-300 bg-white text-slate-800'
                    : 'bg-plum-800 text-white'
                }`}
              >
                {saving === library.denominationId
                  ? 'Saving...'
                  : library.inReach
                    ? 'Turn off'
                    : 'Turn on'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {note && <p className="mt-4 text-xs text-slate-600">{note}</p>}
    </section>
  )
}
