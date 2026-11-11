'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Bell, AlertTriangle, CheckCheck } from 'lucide-react'
import {
  categoryLabel,
  isAlert,
  safeNotificationHref,
  timeAgo,
  type NotificationItem,
} from '@/components/notifications/notification-format'

/** How often an open dashboard refreshes the badge. Paused while the tab is hidden. */
export const BELL_POLL_MS = 60_000
const PREVIEW_LIMIT = 8

interface BellState {
  items: NotificationItem[]
  unreadCount: number
  alertCount: number
}

/**
 * The notification bell every dashboard shows (Slice 25b). It reads only the
 * signed-in person's own notices from /api/notifications and fails quietly:
 * a network error leaves the last known state rather than an error banner in
 * the chrome of every page.
 */
export function NotificationBell({
  centerHref,
  tone = 'light',
}: {
  /** The full notification centre inside this dashboard. */
  centerHref: string
  /** 'dark' for the dark coach/admin sidebars, 'light' for white headers. */
  tone?: 'light' | 'dark'
}) {
  const [state, setState] = useState<BellState>({ items: [], unreadCount: 0, alertCount: 0 })
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/notifications?limit=${PREVIEW_LIMIT}`, { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      setState({
        items: Array.isArray(data.notifications) ? data.notifications : [],
        unreadCount: Number(data.unreadCount) || 0,
        alertCount: Number(data.alertCount) || 0,
      })
    } catch {
      // Keep the last known state.
    }
  }, [])

  useEffect(() => {
    void load()
    const tick = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') void load()
    }
    const timer = setInterval(tick, BELL_POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function markRead(ids: string[]) {
    if (ids.length === 0) return
    setState((s) => {
      const items = s.items.map((n) => (ids.includes(n.id) ? { ...n, isRead: true } : n))
      const newlyRead = s.items.filter((n) => ids.includes(n.id) && !n.isRead)
      return {
        items,
        unreadCount: Math.max(0, s.unreadCount - newlyRead.length),
        alertCount: Math.max(0, s.alertCount - newlyRead.filter(isAlert).length),
      }
    })
    try {
      await fetch('/api/notifications', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationIds: ids }),
      })
    } catch {
      void load()
    }
  }

  async function markAll() {
    setState((s) => ({ items: s.items.map((n) => ({ ...n, isRead: true })), unreadCount: 0, alertCount: 0 }))
    try {
      await fetch('/api/notifications', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markAllRead: true }),
      })
    } catch {
      void load()
    }
  }

  function onItemClick(n: NotificationItem) {
    if (!n.isRead) void markRead([n.id])
    setOpen(false)
  }

  const badge = state.unreadCount > 99 ? '99+' : String(state.unreadCount)
  const buttonTone =
    tone === 'dark'
      ? 'text-plum-200 hover:bg-white/10 hover:text-white'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          state.unreadCount > 0
            ? `Notifications, ${state.unreadCount} unread${state.alertCount ? `, ${state.alertCount} need attention` : ''}`
            : 'Notifications'
        }
        className={`relative inline-flex h-10 w-10 items-center justify-center rounded-full transition ${buttonTone}`}
      >
        <Bell className="h-5 w-5" />
        {state.unreadCount > 0 && (
          <span
            data-testid="bell-badge"
            className={`absolute -right-0.5 -top-0.5 min-w-[1.25rem] rounded-full px-1 text-center text-[11px] font-bold leading-5 text-white ${
              state.alertCount > 0 ? 'bg-rose-600' : 'bg-plum-600'
            }`}
          >
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Recent notifications"
          className="absolute right-0 z-50 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            {state.unreadCount > 0 && (
              <button
                type="button"
                onClick={markAll}
                className="inline-flex items-center gap-1 text-xs font-medium text-plum-700 hover:text-plum-900"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
          </div>

          {state.items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">You are all caught up.</p>
          ) : (
            <ul className="max-h-[24rem] divide-y divide-slate-100 overflow-y-auto">
              {state.items.map((n) => (
                <li key={n.id}>
                  {(() => {
                    const href = safeNotificationHref(n.link)
                    const className = `flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50 ${n.isRead ? '' : 'bg-plum-50/40'}`
                    const body = (
                      <>
                        <span className="mt-1 shrink-0">
                          {isAlert(n) ? (
                            <AlertTriangle className="h-4 w-4 text-rose-600" aria-label="Needs attention" />
                          ) : (
                            <span
                              className={`block h-2 w-2 rounded-full ${n.isRead ? 'bg-transparent' : 'bg-plum-500'}`}
                              aria-hidden="true"
                            />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-900">{n.title}</span>
                          <span className="mt-0.5 line-clamp-2 block text-xs text-slate-600">{n.message}</span>
                          <span className="mt-1 block text-[11px] text-slate-500">
                            {categoryLabel(n.category)} · {timeAgo(n.createdAt)}
                          </span>
                        </span>
                      </>
                    )
                    // A notice with a same-site link navigates; one without only marks itself read.
                    return href ? (
                      <Link href={href} onClick={() => onItemClick(n)} className={className}>
                        {body}
                      </Link>
                    ) : (
                      <button type="button" onClick={() => onItemClick(n)} className={className}>
                        {body}
                      </button>
                    )
                  })()}
                </li>
              ))}
            </ul>
          )}

          <Link
            href={centerHref}
            onClick={() => setOpen(false)}
            className="block border-t border-slate-100 px-4 py-3 text-center text-sm font-medium text-plum-700 hover:bg-slate-50"
          >
            View all notifications
          </Link>
        </div>
      )}
    </div>
  )
}
