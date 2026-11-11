'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Calendar, Loader2, Check } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { CoachService } from '@/lib/coach-directory'

export type ServiceOption = Pick<CoachService, 'id' | 'title' | 'price' | 'type' | 'duration'>

interface Slot {
  startAt: string
  endAt: string
}

const WINDOW_DAYS = 30

function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  })
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

/**
 * Storefront self-booking: pick a service, pick one of the coach's open slots,
 * add an optional note, send the request. A signed-out visitor (401) is sent to
 * register with a safe `next` so they land back on this storefront afterwards.
 */
export function BookSessionDialog({
  handle,
  services,
  basePath,
}: {
  handle: string
  services: ServiceOption[]
  basePath: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [service, setService] = useState<ServiceOption | null>(null)
  const [slots, setSlots] = useState<Slot[] | null>(null)
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [slot, setSlot] = useState<Slot | null>(null)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  // Bumped to force a fresh slot load (e.g. after a 409 "slot just taken").
  const [reloadKey, setReloadKey] = useState(0)

  // Where a signed-out visitor returns after registering a client account.
  // Always the IN-DASHBOARD coach page (not the public storefront path they
  // may be on), so a new client lands inside the dashboard at this coach and
  // continues the booking from there. It is a path within the member role
  // home, which the post-signup redirect (landingDestination) honours --
  // whereas a public /coach/... path would fall back to the role home.
  const bookingPath = `/client/dashboard/meet-your-coach/${encodeURIComponent(handle)}`

  const openDialog = () => {
    setService(null)
    setSlots(null)
    setSlot(null)
    setNote('')
    setError('')
    setSent(false)
    setSubmitting(false)
    setOpen(true)
  }

  // Load open slots whenever the chosen service changes. `cancelled` drops a
  // stale response if the visitor switches service mid-flight.
  useEffect(() => {
    if (!service) return
    let cancelled = false
    setLoadingSlots(true)
    setSlots(null)
    setSlot(null)
    setError('')
    const from = new Date()
    const to = new Date(from.getTime() + WINDOW_DAYS * 24 * 60 * 60 * 1000)
    const qs = new URLSearchParams({
      serviceId: service.id,
      from: from.toISOString(),
      to: to.toISOString(),
    })
    ;(async () => {
      try {
        const res = await fetch(`/api/coach/${handle}/slots?${qs.toString()}`)
        const data = await res.json().catch(() => ({}))
        if (cancelled) return
        if (!res.ok) {
          setError(data?.error ?? 'Could not load available times.')
          setSlots([])
        } else {
          setSlots(Array.isArray(data.slots) ? data.slots : [])
        }
      } catch {
        if (!cancelled) {
          setError('Could not load available times.')
          setSlots([])
        }
      } finally {
        if (!cancelled) setLoadingSlots(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [service, handle, reloadKey])

  const days = useMemo(() => {
    const groups: { label: string; slots: Slot[] }[] = []
    for (const s of slots ?? []) {
      const label = dayLabel(s.startAt)
      const last = groups[groups.length - 1]
      if (last && last.label === label) last.slots.push(s)
      else groups.push({ label, slots: [s] })
    }
    return groups
  }, [slots])

  const submit = async () => {
    if (!service || !slot) return
    setSubmitting(true)
    setError('')
    try {
      const res = await fetch(`/api/coach/${handle}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: service.id,
          startAt: slot.startAt,
          note: note.trim() || undefined,
          clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      })
      if (res.status === 401) {
        router.push('/register?next=' + encodeURIComponent(bookingPath))
        return
      }
      const data = await res.json().catch(() => ({}))
      if (res.status === 409) {
        // Someone grabbed that slot first (or it is no longer open). Drop the
        // stale selection and reload the open times so the visitor re-picks.
        setSlot(null)
        setError(data?.error ?? 'That time was just taken. Please pick another.')
        setReloadKey((k) => k + 1)
        setSubmitting(false)
        return
      }
      if (!res.ok) {
        setError(data?.error ?? 'Could not send your request. Please try again.')
        setSubmitting(false)
        return
      }
      setSent(true)
      setSubmitting(false)
    } catch {
      setError('Could not send your request. Please try again.')
      setSubmitting(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        data-track="cta:request-session"
        className="mt-5 flex items-center justify-center gap-2 w-full rounded-xl bg-mv-plum text-white px-5 py-3.5 text-sm font-semibold hover:bg-mv-plum-soft transition min-h-[48px]"
      >
        <Calendar className="w-4 h-4" />
        Request a session
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="p-0">
          <DialogHeader>
            <DialogTitle>Request a session</DialogTitle>
            <DialogDescription>
              Choose a service and a time. The coach confirms before anything is booked.
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 pb-6 space-y-5">
            {sent ? (
              <div className="text-center py-6">
                <div className="w-12 h-12 mx-auto mb-4 rounded-2xl bg-mv-mist flex items-center justify-center">
                  <Check className="w-6 h-6 text-mv-leaf" />
                </div>
                <p className="text-sm text-mv-ink/75">
                  Request sent -- the coach will confirm and follow up.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-5"
                  onClick={() => setOpen(false)}
                >
                  Close
                </Button>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  {services.length === 0 && (
                    <p className="text-sm text-mv-ink/65">This coach has no bookable services yet.</p>
                  )}
                  {services.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setService(s)}
                      aria-pressed={service?.id === s.id}
                      className={
                        'w-full text-left rounded-xl border p-3 text-sm transition ' +
                        (service?.id === s.id
                          ? 'border-mv-plum bg-mv-mist'
                          : 'border-mv-plum/10 hover:border-mv-rose/50')
                      }
                    >
                      <span className="font-medium text-mv-plum">{s.title}</span>
                      <span className="block text-xs text-mv-ink/65 mt-0.5">
                        {[s.duration, s.price].filter(Boolean).join(' - ')}
                      </span>
                    </button>
                  ))}
                </div>

                {service && (
                  <div>
                    <p className="text-sm font-medium text-mv-plum mb-2">Pick a time</p>
                    {loadingSlots && (
                      <p className="flex items-center gap-2 text-sm text-mv-ink/65">
                        <Loader2 className="w-4 h-4 animate-spin" /> Loading open times...
                      </p>
                    )}
                    {!loadingSlots && slots && slots.length === 0 && !error && (
                      <p className="text-sm text-mv-ink/65">
                        No open times in the next {WINDOW_DAYS} days. Check back soon.
                      </p>
                    )}
                    <div className="space-y-3 max-h-64 overflow-y-auto">
                      {days.map((d) => (
                        <div key={d.label}>
                          <p className="text-xs font-semibold uppercase tracking-wide text-mv-ink/65 mb-1.5">
                            {d.label}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {d.slots.map((s) => (
                              <button
                                key={s.startAt}
                                type="button"
                                data-testid="slot-option"
                                aria-pressed={slot?.startAt === s.startAt}
                                onClick={() => setSlot(s)}
                                className={
                                  'rounded-lg border px-3 py-1.5 text-sm transition ' +
                                  (slot?.startAt === s.startAt
                                    ? 'border-mv-plum bg-mv-plum text-white'
                                    : 'border-mv-plum/15 text-mv-plum hover:border-mv-rose/60')
                                }
                              >
                                {timeLabel(s.startAt)}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {slot && (
                  <div>
                    <label htmlFor="book-note" className="text-sm font-medium text-mv-plum">
                      Note to the coach (optional)
                    </label>
                    <Textarea
                      id="book-note"
                      className="mt-1"
                      maxLength={1000}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="p-3 text-sm text-red-700 bg-red-50 rounded-xl border border-red-200"
                  >
                    {error}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    className="bg-mv-plum hover:bg-mv-plum-soft text-white"
                    disabled={!service || !slot || submitting}
                    onClick={submit}
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                    Send request
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
