'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { parseZoned, toLocalInput } from '@/lib/coach/schedule-tz'
import { apiError, apptWho, type Appt, type ClientOpt } from './types'
import { useModalA11y } from '@/hooks/use-modal-a11y'

const field = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm'
const lbl = 'block text-sm font-medium text-slate-700'

/**
 * Create / edit / cancel one appointment. A new appointment is with an engaged
 * client (picked from the coach's clients) OR coach-only with a free-text label.
 * API errors (409 overlap, 400 bad client/link) are shown inline.
 */
export function AppointmentDialog({
  open,
  appointment,
  timezone,
  defaultDay,
  onClose,
  onSaved,
}: {
  open: boolean
  /** null/undefined = create */
  appointment?: Appt | null
  timezone: string
  /** 'yyyy-MM-dd' used to pre-fill the start of a new appointment */
  defaultDay?: string
  onClose: () => void
  onSaved: () => void
}) {
  const editing = Boolean(appointment)
  const panelRef = useModalA11y<HTMLDivElement>(true, { onClose: () => onClose() })
  const [clients, setClients] = useState<ClientOpt[]>([])
  const [clientUserId, setClientUserId] = useState('')
  const [label, setLabel] = useState('')
  const [title, setTitle] = useState('')
  const [start, setStart] = useState('')
  const [duration, setDuration] = useState('60')
  const [notes, setNotes] = useState('')
  const [meetingLink, setMeetingLink] = useState('')
  const [location, setLocation] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Reset the form whenever the dialog opens or the target appointment changes.
  useEffect(() => {
    if (!open) return
    setError(null)
    setBusy(false)
    if (appointment) {
      const s = new Date(appointment.startAt)
      const e = new Date(appointment.endAt)
      setClientUserId(appointment.clientUserId ?? '')
      setLabel(appointment.clientLabel ?? '')
      setTitle(appointment.title)
      setStart(toLocalInput(s, timezone))
      setDuration(String(Math.max(1, Math.round((e.getTime() - s.getTime()) / 60000))))
      setNotes(appointment.notes ?? '')
      setMeetingLink(appointment.meetingLink ?? '')
      setLocation(appointment.location ?? '')
    } else {
      setClientUserId('')
      setLabel('')
      setTitle('')
      setStart(defaultDay ? `${defaultDay}T09:00` : '')
      setDuration('60')
      setNotes('')
      setMeetingLink('')
      setLocation('')
    }
  }, [open, appointment, timezone, defaultDay])

  useEffect(() => {
    if (!open) return
    let alive = true
    void (async () => {
      try {
        const res = await fetch('/api/coach/schedule/clients')
        if (!res.ok) return
        const j = await res.json()
        if (alive) setClients(j.clients ?? [])
      } catch {
        /* the picker simply stays empty; coach-only label still works */
      }
    })()
    return () => {
      alive = false
    }
  }, [open])

  if (!open) return null

  async function send(url: string, method: 'POST' | 'PATCH', body: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        setError(await apiError(res, 'Could not save the appointment.'))
        return
      }
      onSaved()
      onClose()
    } catch {
      setError('Could not save the appointment.')
    } finally {
      setBusy(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!title.trim()) {
      setError('Title is required.')
      return
    }
    if (!start) {
      setError('Start time is required.')
      return
    }
    const startAt = parseZoned(start, timezone)
    const minutes = Number(duration)
    if (!startAt) {
      setError('Start time is required.')
      return
    }
    if (!Number.isFinite(minutes) || minutes < 1) {
      setError('Duration must be at least 1 minute.')
      return
    }
    const endAt = new Date(startAt.getTime() + minutes * 60000)
    const common = {
      title: title.trim(),
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      notes: notes.trim() || null,
      meetingLink: meetingLink.trim() || null,
      location: location.trim() || null,
    }
    if (appointment) {
      await send(`/api/coach/schedule/appointments/${appointment.id}`, 'PATCH', common)
    } else {
      await send('/api/coach/schedule/appointments', 'POST', {
        ...common,
        clientUserId: clientUserId || null,
        clientLabel: clientUserId ? null : label.trim() || null,
      })
    }
  }

  async function cancelAppointment() {
    if (!appointment) return
    await send(`/api/coach/schedule/appointments/${appointment.id}`, 'PATCH', { status: 'CANCELLED' })
  }

  async function markDelivered() {
    if (!appointment) return
    await send(`/api/coach/schedule/appointments/${appointment.id}`, 'PATCH', { status: 'COMPLETED' })
  }

  const canCancel = editing && appointment?.status === 'SCHEDULED'
  // Only once it has actually ended: a session cannot be delivered before it
  // happens, and marking it asks the client for a testimonial.
  const canDeliver =
    editing && appointment?.status === 'SCHEDULED' && new Date(appointment.endAt) <= new Date()

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={editing ? 'Edit appointment' : 'New appointment'}
        className="relative z-50 max-h-[90dvh] overscroll-contain w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">
            {editing ? 'Edit appointment' : 'New appointment'}
          </h2>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3" noValidate>
          {editing ? (
            <p className="text-sm text-slate-600">
              With <span className="font-medium">{appointment ? apptWho(appointment) : ''}</span>
            </p>
          ) : (
            <>
              <div>
                <label className={lbl} htmlFor="appt-client">
                  Client
                </label>
                <select
                  id="appt-client"
                  className={field}
                  value={clientUserId}
                  onChange={(e) => setClientUserId(e.target.value)}
                >
                  <option value="">Coach-only (no client)</option>
                  {clients.map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {c.displayName}
                    </option>
                  ))}
                </select>
              </div>
              {!clientUserId ? (
                <div>
                  <label className={lbl} htmlFor="appt-label">
                    Label (visible only to you)
                  </label>
                  <input
                    id="appt-label"
                    className={field}
                    value={label}
                    maxLength={120}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </div>
              ) : null}
            </>
          )}

          <div>
            <label className={lbl} htmlFor="appt-title">
              Title
            </label>
            <input
              id="appt-title"
              className={field}
              value={title}
              maxLength={160}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lbl} htmlFor="appt-start">
                Start
              </label>
              <input
                id="appt-start"
                type="datetime-local"
                className={field}
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </div>
            <div>
              <label className={lbl} htmlFor="appt-duration">
                Duration (minutes)
              </label>
              <input
                id="appt-duration"
                type="number"
                min={1}
                className={field}
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              />
            </div>
          </div>
          <p className="-mt-1 text-xs text-slate-500">Times are in {timezone}.</p>
          <div>
            <label className={lbl} htmlFor="appt-link">
              Meeting link
            </label>
            <input
              id="appt-link"
              className={field}
              value={meetingLink}
              placeholder="https://"
              onChange={(e) => setMeetingLink(e.target.value)}
            />
          </div>
          <div>
            <label className={lbl} htmlFor="appt-location">
              Location
            </label>
            <input
              id="appt-location"
              className={field}
              value={location}
              maxLength={300}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
          <div>
            <label className={lbl} htmlFor="appt-notes">
              Notes
            </label>
            <textarea
              id="appt-notes"
              rows={3}
              className={field}
              value={notes}
              maxLength={4000}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div>
              {canDeliver ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={markDelivered}
                  className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                >
                  Mark delivered
                </button>
              ) : null}
              {canCancel ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={cancelAppointment}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Cancel appointment
                </button>
              ) : null}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {editing ? 'Save changes' : 'Create appointment'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
