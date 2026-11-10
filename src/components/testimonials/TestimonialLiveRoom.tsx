'use client'

import { useEffect, useState } from 'react'
import { LiveKitRoom, VideoConference } from '@livekit/components-react'
import '@livekit/components-styles'
import { Button } from '@/components/ui/button'

type Phase =
  | { kind: 'loading' }
  | { kind: 'ready'; url: string; token: string }
  | { kind: 'unavailable' }
  | { kind: 'not-live' }
  | { kind: 'error' }

/**
 * A live testimonial room. Mirrors the prayer-circle LiveRoom (same LiveKitRoom
 * + VideoConference primitives); it first fetches its own short-lived token. The
 * host publishes audio/video; invited watchers are subscribe-only (the token
 * itself enforces that, `isHost` only decides whether to request devices).
 * Loaded lazily by GoLiveTestimonial so LiveKit never ships with the page until
 * someone actually goes live or joins.
 */
export default function TestimonialLiveRoom({
  sessionId,
  isHost = false,
  onLeave,
}: {
  sessionId: string
  isHost?: boolean
  onLeave: () => void
}) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/testimonials/live/${sessionId}/token`)
        if (cancelled) return
        if (res.status === 503) return setPhase({ kind: 'unavailable' })
        if (res.status === 404) return setPhase({ kind: 'not-live' })
        if (!res.ok) return setPhase({ kind: 'error' })
        const data = await res.json()
        if (cancelled) return
        if (!data?.url || !data?.token) return setPhase({ kind: 'unavailable' })
        setPhase({ kind: 'ready', url: data.url, token: data.token })
      } catch {
        if (!cancelled) setPhase({ kind: 'error' })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sessionId])

  if (phase.kind !== 'ready') {
    const message =
      phase.kind === 'loading'
        ? 'Connecting to the live session...'
        : phase.kind === 'unavailable'
          ? "Live video isn't available right now."
          : phase.kind === 'not-live'
            ? "This session isn't live."
            : 'We could not join the live session. Please try again.'
    return (
      <div className="space-y-3" data-testid="live-room-status">
        <p role={phase.kind === 'loading' ? 'status' : 'alert'} className="text-sm text-slate-600">
          {message}
        </p>
        {phase.kind !== 'loading' && (
          <Button size="sm" variant="outline" onClick={onLeave}>
            Close
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3" data-testid="live-room">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-700">
          {isHost ? 'You are live.' : 'You are watching a live testimonial.'}
        </p>
        <Button size="sm" variant="outline" onClick={onLeave}>
          Leave
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div data-lk-theme="default" style={{ height: '70dvh', minHeight: 320 }} className="rounded-lg overflow-hidden">
        <LiveKitRoom
          serverUrl={phase.url}
          token={phase.token}
          connect
          video={isHost}
          audio={isHost}
          onDisconnected={onLeave}
          onError={() => setError('We could not connect to the live session. Please leave and try again.')}
        >
          <VideoConference />
        </LiveKitRoom>
      </div>
    </div>
  )
}
