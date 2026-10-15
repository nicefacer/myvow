'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCheck, Loader2 } from 'lucide-react'
import { categoriesForRole, type NotificationCategory } from '@/lib/notifications/categories'
import {
  categoryLabel,
  isAlert,
  safeNotificationHref,
  timeAgo,
  type NotificationItem,
} from '@/components/notifications/notification-format'

type View = 'all' | 'unread' | 'alerts'

const PAGE = 30

/**
 * The full notification centre, rendered inside every role's dashboard
 * (Slice 25b) so nobody has to leave their portal to read their notices.
 * Filters: everything, unread only, alerts only (ACTION/URGENT), and one
 * category at a time.
 */
export function NotificationCenter({
  role,
  settingsHref,
}: {
  role: string
  /** Where this role changes email/push preferences. */
  settingsHref: string
}) {
  const categories = categoriesForRole(role)
  const [view, setView] = useState<View>('all')
  const [category, setCategory] = useState<NotificationCategory | ''>('')
  const [items, setItems] = useState<NotificationItem[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [counts, setCounts] = useState({ unread: 0, alerts: 0, byCategory: {} as Record<string, number> })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const query = useCallback(
    (after?: string | null) => {
      const p = new URLSearchParams({ limit: String(PAGE) })
      if (view === 'unread') p.set('unread', 'true')
      if (view === 'alerts') p.set('alerts', 'true')
      if (category) p.set('category', category)
      if (after) p.set('cursor', after)
      return `/api/notifications?${p.toString()}`
    },
    [view, category]
  )

  const load = useCallback(
    async (append = false, after: string | null = null) => {
      setLoading(true)
      setError(null)
      try {
        const res = await fetch(query(after), { cache: 'no-store' })
        if (!res.ok) throw new Error('load failed')
        const data = await res.json()
        const rows: NotificationItem[] = Array.isArray(data.notifications) ? data.notifications : []
        setItems((prev) => (append ? [...prev, ...rows] : rows))
        setCursor(data.nextCursor ?? null)
        setCounts({
          unread: Number(data.unreadCount) || 0,
          alerts: Number(data.alertCount) || 0,
          byCategory: data.unreadByCategory ?? {},
        })
      } catch {
        setError('Could not load your notifications. Please try again.')
      } finally {
        setLoading(false)
      }
    },
    [query]
  )

  useEffect(() => {
    void load(false, null)
  }, [load])

  async function put(body: unknown) {
    const res = await fetch('/api/notifications', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error('save failed')
  }

  async function markRead(id: string) {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)))
    try {
      await put({ notificationIds: [id] })
    } catch {
      setError('Could not mark that as read.')
    }
    void load(false, null)
  }

  async function markAll() {
    try {
      await put(category ? { markAllRead: true, category } : { markAllRead: true })
    } catch {
      setError('Could not mark everything as read.')
    }
    void load(false, null)
  }

  const tabs: { id: View; label: string; count?: number }[] = [
    { id: 'all', label: 'All' },
    { id: 'unread', label: 'Unread', count: counts.unread },
    { id: 'alerts', label: 'Needs attention', count: counts.alerts },
  ]

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Notifications</h1>
          <p className="mt-1 text-slate-500">
            Everything happening on your account, newest first. Choose which arrive by email or push in{' '}
            <Link href={settingsHref} className="underline hover:text-mv-plum">
              settings
            </Link>
            .
          </p>
        </div>
        <button
          type="button"
          onClick={markAll}
          disabled={counts.unread === 0}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <CheckCheck className="h-4 w-4" /> Mark {category ? 'these' : 'all'} read
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Filter notifications" className="flex gap-1 rounded-xl bg-slate-100 p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={view === t.id}
              onClick={() => setView(t.id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                view === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
              {t.count ? <span className="ml-1.5 rounded-full bg-plum-100 px-1.5 text-xs text-plum-800">{t.count}</span> : null}
            </button>
          ))}
        </div>
        <label className="sr-only" htmlFor="notification-category">
          Category
        </label>
        <select
          id="notification-category"
          value={category}
          onChange={(e) => setCategory(e.target.value as NotificationCategory | '')}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {categoryLabel(c)}
              {counts.byCategory[c] ? ` (${counts.byCategory[c]})` : ''}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading && items.length === 0 ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-plum-400" />
          </div>
        ) : items.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            {view === 'alerts' ? 'Nothing needs your attention right now.' : 'No notifications here yet.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((n) => {
              const href = safeNotificationHref(n.link)
              return (
                <li key={n.id} className={`flex gap-4 px-5 py-4 ${n.isRead ? '' : 'bg-plum-50/50'}`}>
                  <span className="mt-1 shrink-0">
                    {isAlert(n) ? (
                      <AlertTriangle className="h-5 w-5 text-rose-600" aria-label="Needs attention" />
                    ) : (
                      <span
                        className={`mt-1 block h-2.5 w-2.5 rounded-full ${n.isRead ? 'bg-slate-200' : 'bg-plum-500'}`}
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                    <p className="mt-0.5 text-sm text-slate-600">{n.message}</p>
                    <p className="mt-1.5 text-xs text-slate-400">
                      {categoryLabel(n.category)} · {timeAgo(n.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    {href && (
                      <Link
                        href={href}
                        onClick={() => {
                          if (!n.isRead) void put({ notificationIds: [n.id] }).catch(() => undefined)
                        }}
                        className="text-sm font-medium text-plum-700 hover:text-plum-900"
                      >
                        Open
                      </Link>
                    )}
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => markRead(n.id)}
                        className="text-xs text-slate-500 hover:text-slate-800"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {cursor && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => load(true, cursor)}
            disabled={loading}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {loading ? 'Loading...' : 'Load more'}
          </button>
        </div>
      )}
    </div>
  )
}
