'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  CATEGORIES,
  DEFAULT_PREFS,
  categoriesForRole,
  type ChannelPrefs,
  type NotificationCategory,
} from '@/lib/notifications/categories'
import { CATEGORY_LABELS } from '@/components/notifications/notification-format'
import { EnablePushButton } from '@/components/notifications/EnablePushButton'

const PREFS_URL = '/api/notifications/preferences'

// Labels live with the other display helpers so the bell, centre and this
// matrix never disagree; re-exported for existing importers.
export { CATEGORY_LABELS }

type Channel = 'email' | 'push'
type PrefMap = Record<NotificationCategory, ChannelPrefs>

/**
 * `role` narrows the matrix to the categories that role can receive (a member
 * is never sent sales or admin-queue notices). Without it every category is
 * shown, which is the behaviour before Slice 25b.
 */
export function NotificationPreferences({ role }: { role?: string } = {}) {
  const visible: readonly NotificationCategory[] = role ? categoriesForRole(role) : CATEGORIES
  const [prefs, setPrefs] = useState<PrefMap | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(PREFS_URL)
        if (!res.ok) throw new Error('load failed')
        const data = await res.json()
        if (cancelled) return
        const next = {} as PrefMap
        for (const c of CATEGORIES) next[c] = { ...DEFAULT_PREFS[c], ...(data?.[c] ?? {}) }
        setPrefs(next)
      } catch {
        if (!cancelled) setLoadError(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const toggle = useCallback(
    async (category: NotificationCategory, channel: Channel, value: boolean) => {
      setError(null)
      // Optimistic; rolled back below if the save fails.
      setPrefs((p) => (p ? { ...p, [category]: { ...p[category], [channel]: value } } : p))
      try {
        const res = await fetch(PREFS_URL, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ category, [channel]: value }),
        })
        if (!res.ok) throw new Error('save failed')
      } catch {
        setPrefs((p) => (p ? { ...p, [category]: { ...p[category], [channel]: !value } } : p))
        setError('Could not save that change. Please try again.')
      }
    },
    [],
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 max-w-md">
          Choose how you hear about each kind of update. To get push alerts, also turn push on for
          this device.
        </p>
        <EnablePushButton />
      </div>

      {loadError && (
        <p role="alert" className="text-sm text-red-600">
          Could not load your notification settings.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {!prefs && !loadError && <p className="text-sm text-slate-500">Loading...</p>}

      {prefs && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th scope="col" className="py-2 pr-4 font-medium">Category</th>
                <th scope="col" className="py-2 px-3 font-medium text-center">In-app</th>
                <th scope="col" className="py-2 px-3 font-medium text-center">Email</th>
                <th scope="col" className="py-2 pl-3 font-medium text-center">Push</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((category) => (
                <tr key={category} data-category={category}>
                  <th scope="row" className="py-3 pr-4 text-left font-medium text-slate-900">
                    {CATEGORY_LABELS[category]}
                  </th>
                  <td className="py-3 px-3 text-center text-xs text-slate-500">
                    <span>In-app: always</span>
                  </td>
                  {(['email', 'push'] as const).map((channel) => (
                    <td key={channel} className="py-3 px-3 text-center">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-mv-plum"
                        checked={prefs[category][channel]}
                        onChange={(e) => toggle(category, channel, e.target.checked)}
                        aria-label={`${CATEGORY_LABELS[category]} ${channel === 'email' ? 'email' : 'push'} notifications`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
