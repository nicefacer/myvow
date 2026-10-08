'use client'

import { lazy, Suspense, useEffect, useState } from 'react'
import { Loader2, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

const TestimonialLiveRoom = lazy(() => import('@/components/testimonials/TestimonialLiveRoom'))

type Person = { id: string; displayName: string }
type InvitedSession = { id: string; title: string | null; status: string }
type Active = { sessionId: string; isHost: boolean }

/**
 * Entry point for live testimonials: the host schedules + starts a session in
 * one click, then gets the room plus an invite-a-friend picker and an End
 * button. Invitees see any LIVE session they were invited to and can watch it.
 * (The picker lists mutual friends only; the invite route enforces the same gate.)
 */
export function GoLiveTestimonial() {
  const [active, setActive] = useState<Active | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [invited, setInvited] = useState<InvitedSession[]>([])

  useEffect(() => {
    let cancelled = false
    fetch('/api/testimonials/live')
      .then((r) => (r.ok ? r.json() : { invited: [] }))
      .then((d) => {
        if (!cancelled) setInvited((d.invited ?? []).filter((s: InvitedSession) => s.status === 'LIVE'))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function goLive() {
    setStarting(true)
    setError(null)
    try {
      const sched = await fetch('/api/testimonials/live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      if (!sched.ok) throw new Error('schedule')
      const id: string | undefined = (await sched.json())?.session?.id
      if (!id) throw new Error('schedule')
      const start = await fetch(`/api/testimonials/live/${id}/start`, { method: 'POST' })
      if (!start.ok) throw new Error('start')
      setActive({ sessionId: id, isHost: true })
    } catch {
      setError('We could not start a live testimonial. Please try again.')
    } finally {
      setStarting(false)
    }
  }

  async function endSession() {
    if (!active) return
    try {
      await fetch(`/api/testimonials/live/${active.sessionId}/end`, { method: 'POST' })
    } catch {
      // Leaving the room regardless; the host can end it again later.
    }
    setActive(null)
  }

  if (active) {
    return (
      <Card>
        <CardContent className="p-5 space-y-4">
          <Suspense fallback={<p className="text-sm text-slate-500">Loading live room...</p>}>
            <TestimonialLiveRoom
              sessionId={active.sessionId}
              isHost={active.isHost}
              onLeave={active.isHost ? endSession : () => setActive(null)}
            />
          </Suspense>
          {active.isHost && (
            <div className="space-y-3">
              <InviteFriend sessionId={active.sessionId} />
              <Button size="sm" variant="outline" onClick={endSession}>
                End session
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardContent className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">Share your story live with friends you invite.</p>
          <Button size="sm" onClick={goLive} disabled={starting}>
            {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Video className="w-4 h-4 mr-2" />}
            Record a live testimonial
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        {invited.length > 0 && (
          <ul className="space-y-2">
            {invited.map((s) => (
              <li key={s.id} className="flex items-center justify-between text-sm text-slate-700">
                <span>{s.title || 'A live testimonial'} is live now</span>
                <Button size="sm" variant="outline" onClick={() => setActive({ sessionId: s.id, isHost: false })}>
                  Watch
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function InviteFriend({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState(false)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [targetId, setTargetId] = useState('')
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function openPicker() {
    setOpen(true)
    if (people !== null) return
    try {
      // Mutual friends only: exactly the people the invite route will accept.
      const res = await fetch('/api/testimonials/live/friends')
      const data = await res.json()
      setPeople(data.friends ?? [])
    } catch {
      setPeople([])
    }
  }

  async function send() {
    if (!targetId) return
    setSending(true)
    setMessage(null)
    try {
      const res = await fetch(`/api/testimonials/live/${sessionId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: targetId }),
      })
      setMessage(res.ok ? 'Invitation sent.' : 'Could not send the invitation.')
      if (res.ok) setTargetId('')
    } catch {
      setMessage('Could not send the invitation.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-2">
      {!open ? (
        <Button size="sm" variant="outline" onClick={openPicker}>
          Invite a friend
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="invite-testimonial-friend" className="sr-only">
            Friend to invite
          </label>
          <select
            id="invite-testimonial-friend"
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">{people === null ? 'Loading...' : 'Choose a friend'}</option>
            {(people ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
          <Button size="sm" onClick={send} disabled={!targetId || sending}>
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send invite'}
          </Button>
        </div>
      )}
      {message && (
        <p role="status" className="text-sm text-slate-600">
          {message}
        </p>
      )}
    </div>
  )
}
