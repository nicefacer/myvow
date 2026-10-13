'use client'

/**
 * The dashboard notification bell.
 *
 * One component, mounted in every dashboard layout -- the same
 * one-component-every-role rule AccountSettings follows, so a coach, an
 * admin and a member see identical behaviour and a fix lands everywhere at
 * once.
 *
 * Until this shipped there was a bell in the public site header and none in
 * any dashboard, which is to say: none in the five places where the people
 * who need alerts actually work. A coach only learned about a booking by
 * opening the page the booking was on.
 *
 * Reads the existing /api/notifications route, which already returns
 * `unreadCount` alongside the rows, so the badge needs no second endpoint.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Bell, CheckCheck, Loader2 } from 'lucide-react'
import { CATEGORY_LABELS, isValidCategory } from '@/lib/notifications/categories'

const API = '/api/notifications'

/** How often the badge re-checks. */
const POLL_MS = 60_000

interface Row {
  id: string
  title: string
  message: string
  link: string | null
  isRead: boolean
  category: string
  createdAt: string
}

/** "4m", "3h", "2d" -- short, because it sits in a narrow dropdown. */
function shortAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  if (!Number.isFinite(ms) || ms < 0) return 'now'
  const mins = Math.floor(ms / 60_000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  return `${Math.floor(days / 7)}w`
}

function categoryLabel(category: string): string {
  return isValidCategory(category) ? CATEGORY_LABELS[category] : 'Notification'
}

export function NotificationBell({
  /** Where "See all" goes. Per dashboard, so the link stays inside it. */
  allHref = '/notifications',
  /** `dark` for the plum/slate sidebars, `light` for white chrome. */
  tone = 'light',
}: {
  allHref?: string
  tone?: 'light' | 'dark'
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(API)
      if (!res.ok) throw new Error(String(res.status))
      const data = await res.json()
      setRows(Array.isArray(data?.notifications) ? data.notifications.slice(0, 12) : [])
      setUnread(Number(data?.unreadCount) || 0)
      setFailed(false)
    } catch {
      // A bell that cannot reach the API must not render a zero badge: zero
      // and unknown are different answers, and the first one is a lie.
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => {
      void load()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [load])

  // Close on an outside click and on Escape. A dropdown that traps the page
  // is worse than no dropdown.
  useEffect(() => {
    if (!open) return
    function onDown(event: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function markAllRead() {
    // Optimistic, then reconcile. The badge is the thing people watch, so it
    // should move on the click rather than after a round trip.
    setRows((prev) => prev.map((row) => ({ ...row, isRead: true })))
    setUnread(0)
    try {
      await fetch(API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markAllRead: true }),
      })
    } catch {
      void load()
    }
  }

  async function markOne(id: string) {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, isRead: true } : row)))
    setUnread((n) => Math.max(0, n - 1))
    try {
      await fetch(API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationIds: [id] }),
      })
    } catch {
      void load()
    }
  }

  const dark = tone === 'dark'

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        className={`relative rounded-lg p-2 transition-colors ${
          dark ? 'text-plum-200 hover:bg-plum-900/60 hover:text-white' : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white"
            // The count is already in the button's aria-label, so the badge
            // itself would read it out a second time.
            aria-hidden="true"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 text-xs font-medium text-plum-700 hover:text-plum-900"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {loading ? (
              <p className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading
              </p>
            ) : failed ? (
              <p className="px-4 py-8 text-center text-sm text-slate-500">
                Could not load notifications.{' '}
                <button type="button" onClick={() => void load()} className="underline hover:text-slate-700">
                  Retry
                </button>
              </p>
            ) : rows.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-500">Nothing yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const body = (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`text-sm ${
                            row.isRead ? 'font-medium text-slate-700' : 'font-semibold text-slate-900'
                          }`}
                        >
                          {row.title}
                        </p>
                        <span className="shrink-0 text-xs text-slate-400">{shortAgo(row.createdAt)}</span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{row.message}</p>
                      <p className="mt-1 text-[11px] uppercase tracking-wide text-slate-400">
                        {categoryLabel(row.category)}
                      </p>
                    </>
                  )
                  return (
                    <li key={row.id} className={row.isRead ? '' : 'bg-plum-50/40'}>
                      {row.link ? (
                        <Link
                          href={row.link}
                          onClick={() => {
                            if (!row.isRead) void markOne(row.id)
                            setOpen(false)
                          }}
                          className="block px-4 py-3 hover:bg-slate-50"
                        >
                          {body}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (!row.isRead) void markOne(row.id)
                          }}
                          className="block w-full px-4 py-3 text-left hover:bg-slate-50"
                        >
                          {body}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="border-t border-slate-100 bg-slate-50 px-4 py-2.5">
            <Link
              href={allHref}
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-plum-700 hover:text-plum-900"
            >
              See all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
