'use client'

import { useEffect, useState } from 'react'
import { Check, CreditCard, Inbox, X } from 'lucide-react'
import { browserTimezone, formatDateTime, formatTime } from '@/lib/coach/schedule-tz'

/** A PENDING client booking request, serialised from the server page (dates as ISO strings). */
export type BookingRequestItem = {
  id: string
  serviceTitle: string
  clientDisplayName: string
  startAt: string
  endAt: string
  note: string | null
}

type Action = 'confirm' | 'decline' | 'payment-link'

const BASE = '/api/coach/schedule/booking-requests'

/**
 * The coach's inbox of PENDING client booking requests: Confirm (becomes an
 * appointment), Decline, or send an external payment link into the 1:1 chat.
 * Confirm/decline optimistically remove the row on success.
 */
export function BookingRequestsPanel({ requests }: { requests: BookingRequestItem[] }) {
  const [rows, setRows] = useState<BookingRequestItem[]>(requests)
  const [busy, setBusy] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  // UTC first so server and client markup match; switch to the coach's zone after mount.
  const [tz, setTz] = useState('UTC')
  useEffect(() => setTz(browserTimezone()), [])

  async function post(id: string, action: Action, body?: unknown): Promise<boolean> {
    setBusy(id)
    setErrors((e) => {
      const rest = { ...e }
      delete rest[id]
      return rest
    })
    try {
      const res = await fetch(`${BASE}/${id}/${action}`, {
        method: 'POST',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        setErrors((e) => ({ ...e, [id]: data.error || 'Something went wrong. Please try again.' }))
        return false
      }
      return true
    } catch {
      setErrors((e) => ({ ...e, [id]: 'Network error. Please try again.' }))
      return false
    } finally {
      setBusy(null)
    }
  }

  async function resolve(id: string, action: 'confirm' | 'decline') {
    if (await post(id, action)) setRows((r) => r.filter((x) => x.id !== id))
  }

  async function sendLink(id: string) {
    const url = window.prompt('Payment link to send to the client (https://...)')?.trim()
    if (!url) return
    if (await post(id, 'payment-link', { url })) setNotes((n) => ({ ...n, [id]: 'Payment link sent.' }))
  }

  const btn = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50'

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="booking-requests">
      <h2 id="booking-requests" className="flex items-center gap-2 font-bold text-slate-900">
        <Inbox className="h-5 w-5 text-mv-plum" /> Booking requests
        {rows.length > 0 ? (
          <span className="rounded-full bg-mv-plum px-2 py-0.5 text-xs text-white">{rows.length}</span>
        ) : null}
      </h2>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-slate-600">No pending booking requests.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {rows.map((r) => {
            const disabled = busy === r.id
            return (
              <li key={r.id} className="space-y-2 py-3 text-sm">
                <div>
                  <div className="font-medium text-slate-900">{r.serviceTitle}</div>
                  <div className="text-slate-600">
                    {r.clientDisplayName} &middot; {formatDateTime(new Date(r.startAt), tz)} -{' '}
                    {formatTime(new Date(r.endAt), tz)} ({tz})
                  </div>
                  {r.note ? <p className="mt-1 whitespace-pre-wrap text-slate-500">{r.note}</p> : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => resolve(r.id, 'confirm')}
                    className={`${btn} bg-mv-plum text-white hover:opacity-90`}
                  >
                    <Check className="h-4 w-4" /> Confirm
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => resolve(r.id, 'decline')}
                    className={`${btn} border border-slate-300 text-slate-700 hover:bg-slate-50`}
                  >
                    <X className="h-4 w-4" /> Decline
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => sendLink(r.id)}
                    className={`${btn} border border-slate-300 text-slate-700 hover:bg-slate-50`}
                  >
                    <CreditCard className="h-4 w-4" /> Send payment link
                  </button>
                </div>
                {errors[r.id] ? (
                  <p role="alert" className="text-sm text-red-600">
                    {errors[r.id]}
                  </p>
                ) : null}
                {notes[r.id] && !errors[r.id] ? (
                  <p role="status" className="text-sm text-emerald-700">
                    {notes[r.id]}
                  </p>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
