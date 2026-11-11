'use client'

import { lazy, Suspense, useEffect, useState, useCallback } from 'react'
import { Loader2, HeartHandshake, Users, ArrowLeft, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { formatDate } from '@/lib/utils'
import { FeatureLock } from '@/components/plans/FeatureLock'
import type { Plan } from '@/lib/plans'
import { ScheduleSession } from '@/components/prayer-circles/ScheduleSession'
import { CaptionedVideo } from '@/components/media/CaptionedVideo'

// The LiveKit client only loads when someone actually joins a live session.
const LiveRoom = lazy(() => import('@/components/prayer-circles/LiveRoom'))

const MEMBER_CAP = 100
const FEED_DAYS = 30

type CircleSummary = {
  id: string
  name: string
  description: string
  leaderName: string
  memberCount: number
  isMember: boolean
}

type CirclePost = { id: string; content: string; createdAt: string; authorFirstName: string }
type CircleSession = {
  id: string
  scheduledAt: string
  status: string
  recordingMediaId?: string | null
  recordedAt?: string | null
}
type CircleDetail = {
  id: string
  name: string
  description: string
  leaderName: string
  posts: CirclePost[]
  isLeader?: boolean
  memberCount?: number
  memberCap?: number
  sessions?: CircleSession[]
}
type Person = { id: string; firstName: string }
type LiveState =
  | { phase: 'idle' }
  | { phase: 'joining' }
  | { phase: 'unconfigured' }
  | { phase: 'error' }
  | { phase: 'in'; url: string; token: string }

/**
 * Prayer Circles -- Miracle Mirror only. The whole surface is wrapped in
 * FeatureLock so a Free/Stander member sees exactly what they're missing
 * (per the Upgrade-CTA acceptance criterion) instead of an empty page.
 */
export function PrayerCirclesHub({ currentPlan, upgradeHref }: { currentPlan: Plan; upgradeHref?: string }) {
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum flex items-center gap-2">
          <HeartHandshake className="w-6 h-6 text-mv-rose-ink" />
          Prayer Circles
        </h1>
        <p className="text-slate-500 mt-1">
          Small, vetted, led circles of women praying through restoration together.
        </p>
      </div>
      <FeatureLock
        plan={currentPlan}
        feature="prayer_circles"
        upgradeHref={upgradeHref}
        reason="Prayer Circles are a Miracle Mirror feature -- vetted, led, and private to their members."
      >
        <PrayerCirclesContent />
      </FeatureLock>
    </div>
  )
}

function PrayerCirclesContent() {
  const [circles, setCircles] = useState<CircleSummary[] | null>(null)
  const [selected, setSelected] = useState<CircleDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [joiningId, setJoiningId] = useState<string | null>(null)
  const [postContent, setPostContent] = useState('')
  const [posting, setPosting] = useState(false)

  const loadCircles = useCallback(async () => {
    const res = await fetch('/api/prayer-circles')
    const data = await res.json()
    setCircles(data.circles ?? [])
  }, [])

  useEffect(() => { loadCircles() }, [loadCircles])

  async function openCircle(circle: CircleSummary) {
    if (!circle.isMember) return
    setLoadingDetail(true)
    try {
      const res = await fetch(`/api/prayer-circles/${circle.id}`)
      const data = await res.json()
      setSelected(data.circle ?? null)
    } finally {
      setLoadingDetail(false)
    }
  }

  async function join(circleId: string) {
    setJoiningId(circleId)
    try {
      await fetch(`/api/prayer-circles/${circleId}/join`, { method: 'POST' })
      await loadCircles()
    } finally {
      setJoiningId(null)
    }
  }

  async function refreshSelected() {
    if (!selected) return
    const res = await fetch(`/api/prayer-circles/${selected.id}`)
    const data = await res.json()
    setSelected(data.circle ?? null)
  }

  async function submitPost() {
    if (!selected || !postContent.trim()) return
    setPosting(true)
    try {
      await fetch(`/api/prayer-circles/${selected.id}/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: postContent }),
      })
      setPostContent('')
      await refreshSelected()
    } finally {
      setPosting(false)
    }
  }

  if (selected) {
    return (
      <CircleView
        circle={selected}
        onBack={() => setSelected(null)}
        onRefresh={refreshSelected}
        postContent={postContent}
        setPostContent={setPostContent}
        posting={posting}
        submitPost={submitPost}
      />
    )
  }

  if (circles === null) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
      </div>
    )
  }

  if (circles.length === 0) {
    return <p className="text-sm text-slate-500 py-6">No circles are open yet -- check back soon.</p>
  }

  return (
    <div className="grid gap-4">
      {circles.map((c) => (
        <Card key={c.id}>
          <CardContent className="p-5 space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-slate-900">{c.name}</p>
              <span className="flex items-center gap-1 text-xs text-slate-500">
                <Users className="w-3.5 h-3.5" /> {c.memberCount}
                {c.memberCount >= MEMBER_CAP && <span> - Full ({MEMBER_CAP})</span>}
              </span>
            </div>
            <p className="text-sm text-slate-600">{c.description}</p>
            <p className="text-xs text-slate-500">Led by {c.leaderName}</p>
            {c.isMember ? (
              <Button size="sm" variant="outline" onClick={() => openCircle(c)} disabled={loadingDetail}>
                {loadingDetail ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Open circle'}
              </Button>
            ) : (
              <Button size="sm" onClick={() => join(c.id)} disabled={joiningId === c.id || c.memberCount >= MEMBER_CAP}>
                {joiningId === c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Join circle'}
              </Button>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function CircleView({
  circle,
  onBack,
  onRefresh,
  postContent,
  setPostContent,
  posting,
  submitPost,
}: {
  circle: CircleDetail
  onBack: () => void
  onRefresh: () => Promise<void>
  postContent: string
  setPostContent: (v: string) => void
  posting: boolean
  submitPost: () => void
}) {
  const [live, setLive] = useState<LiveState>({ phase: 'idle' })
  const [busySessionId, setBusySessionId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const sessions = circle.sessions ?? []
  const liveSession = sessions.find((x) => x.status === 'LIVE')
  const memberCount = circle.memberCount ?? 0
  const cap = circle.memberCap ?? MEMBER_CAP
  const isFull = memberCount >= cap

  async function joinLive(sessionId: string) {
    setLive({ phase: 'joining' })
    try {
      const res = await fetch(`/api/prayer-circles/${circle.id}/sessions/${sessionId}/token`)
      if (res.status === 503) {
        setLive({ phase: 'unconfigured' })
        return
      }
      if (!res.ok) {
        setLive({ phase: 'error' })
        return
      }
      const data = await res.json()
      if (!data?.url || !data?.token) {
        setLive({ phase: 'error' })
        return
      }
      setLive({ phase: 'in', url: data.url, token: data.token })
    } catch {
      setLive({ phase: 'error' })
    }
  }

  async function lifecycle(sessionId: string, action: 'start' | 'end') {
    setBusySessionId(sessionId)
    setActionError(null)
    try {
      const res = await fetch(`/api/prayer-circles/${circle.id}/sessions/${sessionId}/${action}`, { method: 'POST' })
      if (!res.ok) {
        setActionError(action === 'start' ? 'Could not start the session.' : 'Could not end the session.')
        return
      }
      await onRefresh()
    } catch {
      setActionError('Something went wrong. Please try again.')
    } finally {
      setBusySessionId(null)
    }
  }

  // 30-day activity feed: sessions + posts, newest first.
  const cutoff = Date.now() - FEED_DAYS * 24 * 60 * 60 * 1000
  const feed = [
    ...sessions
      .filter((x) => new Date(x.scheduledAt).getTime() >= cutoff)
      .map((x) => ({ kind: 'session' as const, id: x.id, at: x.scheduledAt, session: x })),
    ...circle.posts
      .filter((p) => new Date(p.createdAt).getTime() >= cutoff)
      .map((p) => ({ kind: 'post' as const, id: p.id, at: p.createdAt, post: p })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())

  const openSessions = sessions.filter((x) => x.status === 'SCHEDULED' || x.status === 'LIVE')

  // Recordings still inside their 7-day member watch window (the media route
  // enforces the real member + window gate; this only decides what to list).
  const WATCH_MS = 7 * 24 * 60 * 60 * 1000
  const recordings = sessions.filter(
    (x) => x.recordingMediaId && x.recordedAt && Date.now() - new Date(x.recordedAt).getTime() < WATCH_MS
  )

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-plum-800"
      >
        <ArrowLeft className="w-4 h-4" /> All circles
      </button>
      <div>
        <h2 className="text-xl font-bold text-mv-plum">{circle.name}</h2>
        <p className="text-sm text-slate-500">Led by {circle.leaderName}</p>
        <p className="text-sm text-slate-600 mt-2">{circle.description}</p>
        {circle.memberCount !== undefined && (
          <p className="text-xs text-slate-500 mt-2 flex items-center gap-1" data-testid="member-count">
            <Users className="w-3.5 h-3.5" /> {memberCount} / {cap} members
            {isFull && <span className="font-medium text-mv-plum"> - Full ({cap})</span>}
          </p>
        )}
      </div>

      {live.phase === 'in' ? (
        <Suspense fallback={<Loader2 className="w-5 h-5 animate-spin text-plum-400" />}>
          <LiveRoom url={live.url} token={live.token} onLeave={() => setLive({ phase: 'idle' })} />
        </Suspense>
      ) : (
        liveSession && (
          <Card>
            <CardContent className="p-5 space-y-2">
              <p className="text-sm font-medium text-slate-800 flex items-center gap-2">
                <Video className="w-4 h-4 text-mv-rose-ink" /> A live prayer session is happening now.
              </p>
              {live.phase === 'unconfigured' ? (
                <Button size="sm" disabled>
                  Live video is not configured
                </Button>
              ) : (
                <Button size="sm" onClick={() => joinLive(liveSession.id)} disabled={live.phase === 'joining'}>
                  {live.phase === 'joining' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Join live'}
                </Button>
              )}
              {live.phase === 'error' && (
                <p role="alert" className="text-sm text-red-600">
                  Could not join the live session. Please try again.
                </p>
              )}
            </CardContent>
          </Card>
        )
      )}

      {circle.isLeader && (
        <Card>
          <CardContent className="p-5 space-y-4">
            <ScheduleSession circleId={circle.id} onScheduled={onRefresh} />
            {openSessions.length > 0 && (
              <ul className="space-y-2">
                {openSessions.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-slate-700">
                      {formatDateTime(x.scheduledAt)} ({x.status === 'LIVE' ? 'live' : 'scheduled'})
                    </span>
                    {x.status === 'SCHEDULED' ? (
                      <Button size="sm" variant="outline" disabled={busySessionId === x.id} onClick={() => lifecycle(x.id, 'start')}>
                        Start session
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" disabled={busySessionId === x.id} onClick={() => lifecycle(x.id, 'end')}>
                        End session
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {actionError && (
              <p role="alert" className="text-sm text-red-600">
                {actionError}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {recordings.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-700">Recordings</h3>
          {recordings.map((x) => (
            <Card key={`rec-${x.id}`}>
              <CardContent className="p-4 space-y-2">
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <Video className="w-3.5 h-3.5 text-mv-rose-ink" /> {formatDate(x.scheduledAt)}
                </p>
                <CaptionedVideo
                  controls
                  playsInline
                  preload="metadata"
                  aria-label={`Prayer session recording from ${formatDate(x.scheduledAt)}`}
                  mediaId={x.recordingMediaId ?? ''}
                  className="w-full max-h-96 rounded-lg bg-black"
                />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <InviteFriend circleId={circle.id} disabled={isFull} />

      <Card>
        <CardContent className="p-5 space-y-3">
          <Textarea aria-label="Prayer request"
            value={postContent}
            onChange={(e) => setPostContent(e.target.value)}
            placeholder="Share a prayer request with your circle..."
            rows={3}
          />
          <Button onClick={submitPost} disabled={posting || !postContent.trim()} size="sm">
            {posting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Share'}
          </Button>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-700">Last 30 days</h3>
        {feed.length === 0 ? (
          <p className="text-sm text-slate-500">No activity yet -- be the first to share a prayer request.</p>
        ) : (
          feed.map((item) =>
            item.kind === 'post' ? (
              <Card key={`p-${item.id}`}>
                <CardContent className="p-4">
                  <p className="text-sm text-slate-700 whitespace-pre-wrap">{item.post.content}</p>
                  <p className="text-xs text-slate-500 mt-2">
                    {item.post.authorFirstName} - {formatDate(item.post.createdAt)}
                  </p>
                </CardContent>
              </Card>
            ) : (
              <Card key={`s-${item.id}`}>
                <CardContent className="p-4">
                  <p className="text-sm text-slate-700 flex items-center gap-2">
                    <Video className="w-4 h-4 text-mv-rose-ink" />
                    {sessionLabel(item.session.status)} - {formatDate(item.session.scheduledAt)}
                  </p>
                </CardContent>
              </Card>
            )
          )
        )}
      </div>
    </div>
  )
}

function sessionLabel(status: string): string {
  switch (status) {
    case 'LIVE': return 'Live session in progress'
    case 'ENDED': return 'Live session held'
    case 'CANCELLED': return 'Live session cancelled'
    default: return 'Live session scheduled'
  }
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function InviteFriend({ circleId, disabled }: { circleId: string; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [targetId, setTargetId] = useState('')
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function openPicker() {
    setOpen(true)
    if (people !== null) return
    try {
      const res = await fetch('/api/friends/discover')
      const data = await res.json()
      setPeople(data.people ?? [])
    } catch {
      setPeople([])
    }
  }

  async function send() {
    if (!targetId) return
    setSending(true)
    setMessage(null)
    try {
      const res = await fetch(`/api/prayer-circles/${circleId}/invite`, {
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

  if (disabled) {
    return <p className="text-xs text-slate-500">This circle is full, so new invitations are paused.</p>
  }

  return (
    <div className="space-y-2">
      {!open ? (
        <Button size="sm" variant="outline" onClick={openPicker}>
          Invite a friend
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="invite-friend" className="sr-only">
            Friend to invite
          </label>
          <select
            id="invite-friend"
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">{people === null ? 'Loading...' : 'Choose a friend'}</option>
            {(people ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.firstName}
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
