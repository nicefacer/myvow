'use client'

import { useEffect, useState, useCallback } from 'react'
import { Quote, Loader2, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { formatDate } from '@/lib/utils'
import { CaptionedVideo } from '@/components/media/CaptionedVideo'
import { CaptionUploader } from '@/components/media/CaptionUploader'

type WallTestimonial = {
  id: string
  authorDisplayName: string
  title: string | null
  body: string
  imageUrl: string | null
  videoMediaId?: string | null
  approvedAt: string | null
}

type MyTestimonial = {
  id: string
  title: string | null
  body: string
  videoMediaId?: string | null
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  createdAt: string
  approvedAt: string | null
}

type QueueTestimonial = {
  id: string
  authorDisplayName: string
  title: string | null
  body: string
  moderationFlag: string | null
  createdAt: string
}

function statusVariant(status: MyTestimonial['status']) {
  if (status === 'APPROVED') return 'success' as const
  if (status === 'REJECTED') return 'destructive' as const
  return 'secondary' as const
}

/**
 * The testimonials wall, shared by all three role dashboards: read the
 * approved wall, share a testimony (lands PENDING), see your own submissions'
 * status, and — for staff — a lightweight moderation queue. Available to
 * every plan.
 */
export function TestimonialsWall({ isStaff = false }: { isStaff?: boolean }) {
  const [tab, setTab] = useState('wall')
  const [wall, setWall] = useState<WallTestimonial[]>([])
  const [wallLoading, setWallLoading] = useState(true)
  const [mine, setMine] = useState<MyTestimonial[]>([])
  const [mineLoading, setMineLoading] = useState(false)
  const [queue, setQueue] = useState<QueueTestimonial[]>([])
  const [queueLoading, setQueueLoading] = useState(false)

  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const loadWall = useCallback(async () => {
    setWallLoading(true)
    try {
      const res = await fetch('/api/testimonials?page=1&limit=20')
      const data = await res.json()
      setWall(data.testimonials ?? [])
    } finally {
      setWallLoading(false)
    }
  }, [])

  const loadMine = useCallback(async () => {
    setMineLoading(true)
    try {
      const res = await fetch('/api/testimonials?mine=1')
      const data = await res.json()
      setMine(data.testimonials ?? [])
    } finally {
      setMineLoading(false)
    }
  }, [])

  const loadQueue = useCallback(async () => {
    setQueueLoading(true)
    try {
      const res = await fetch('/api/admin/testimonials')
      const data = await res.json()
      setQueue(data.testimonials ?? [])
    } finally {
      setQueueLoading(false)
    }
  }, [])

  useEffect(() => {
    loadWall()
  }, [loadWall])

  useEffect(() => {
    if (tab === 'mine') loadMine()
    if (tab === 'queue') loadQueue()
  }, [tab, loadMine, loadQueue])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitError('')
    setSubmitting(true)
    try {
      const res = await fetch('/api/testimonials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title || undefined, body, anonymous }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSubmitError(data.error ?? 'Could not submit your testimony.')
        return
      }
      setSubmitted(true)
      setTitle('')
      setBody('')
      setAnonymous(false)
    } catch {
      setSubmitError('Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  async function decide(id: string, decision: 'APPROVE' | 'REJECT') {
    await fetch(`/api/admin/testimonials/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    })
    setQueue((q) => q.filter((t) => t.id !== id))
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Testimonials</h1>
        <p className="text-slate-500 mt-1">
          Stories of restoration from the MyVow community — post your own, or read what God has done.
        </p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="wall">Wall</TabsTrigger>
          <TabsTrigger value="share">Share your story</TabsTrigger>
          <TabsTrigger value="mine">My submissions</TabsTrigger>
          {isStaff && <TabsTrigger value="queue">Moderation queue</TabsTrigger>}
        </TabsList>

        <TabsContent value="wall">
          {wallLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
            </div>
          ) : wall.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No testimonies yet — be the first to share.</p>
          ) : (
            <div className="grid gap-4 mt-4">
              {wall.map((t) => (
                <Card key={t.id}>
                  <CardContent className="p-6">
                    {t.videoMediaId && (
                      <CaptionedVideo
                        controls
                        playsInline
                        preload="metadata"
                        aria-label={`Video testimony from ${t.authorDisplayName}`}
                        mediaId={t.videoMediaId}
                        className="w-full rounded-xl bg-black mb-3 max-h-96"
                      />
                    )}
                    <Quote className="w-5 h-5 text-plum-300 mb-2" />
                    {t.title && <p className="font-semibold text-slate-900 mb-1">{t.title}</p>}
                    <p className="text-slate-700 whitespace-pre-wrap">{t.body}</p>
                    <p className="text-xs text-slate-500 mt-3">
                      {t.authorDisplayName}
                      {t.approvedAt ? ` · ${formatDate(t.approvedAt)}` : ''}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="share">
          <Card className="mt-4">
            <CardContent className="p-6">
              {submitted ? (
                <div className="text-center py-6">
                  <p className="font-medium text-slate-900">Thank you for sharing.</p>
                  <p className="text-sm text-slate-500 mt-1">
                    Your testimony is pending review and will appear on the wall once approved.
                  </p>
                  <Button variant="outline" className="mt-4" onClick={() => setSubmitted(false)}>
                    Share another
                  </Button>
                </div>
              ) : (
                <form onSubmit={submit} className="space-y-4">
                  {submitError && (
                    <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                      {submitError}
                    </p>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="testimonial-title">Title (optional)</Label>
                    <Input
                      id="testimonial-title"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={160}
                      placeholder="A short headline for your story"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="testimonial-body">Your testimony</Label>
                    <Textarea
                      id="testimonial-body"
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      required
                      minLength={20}
                      maxLength={5000}
                      rows={8}
                      placeholder="What has MyVow's work done in your marriage or your walk with God?"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-sm text-slate-600">
                    <input
                      type="checkbox"
                      checked={anonymous}
                      onChange={(e) => setAnonymous(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Post anonymously (shown as &quot;A MyVow member&quot;)
                  </label>
                  <Button type="submit" disabled={submitting || body.trim().length < 20}>
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit for review'}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="mine">
          {mineLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
            </div>
          ) : mine.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">You haven&apos;t submitted a testimony yet.</p>
          ) : (
            <div className="grid gap-3 mt-4">
              {mine.map((t) => (
                <Card key={t.id}>
                  <CardContent className="p-5 flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      {t.title && <p className="font-medium text-slate-900">{t.title}</p>}
                      {t.videoMediaId && (
                        <>
                          <CaptionedVideo
                            controls
                            playsInline
                            preload="metadata"
                            aria-label="Your video testimony"
                            mediaId={t.videoMediaId}
                            className="w-full rounded-lg bg-black my-2 max-h-64"
                          />
                          <CaptionUploader mediaId={t.videoMediaId} className="mb-2" />
                        </>
                      )}
                      <p className="text-sm text-slate-600 line-clamp-2">{t.body}</p>
                      <p className="text-xs text-slate-500 mt-1">{formatDate(t.createdAt)}</p>
                    </div>
                    <Badge variant={statusVariant(t.status)}>{t.status}</Badge>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {isStaff && (
          <TabsContent value="queue">
            {queueLoading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
              </div>
            ) : queue.length === 0 ? (
              <p className="text-sm text-slate-500 py-6">Nothing pending review.</p>
            ) : (
              <div className="grid gap-3 mt-4">
                {queue.map((t) => (
                  <Card key={t.id}>
                    <CardContent className="p-5 space-y-3">
                      {t.moderationFlag && (
                        <p className="flex items-start gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
                          {t.moderationFlag}
                        </p>
                      )}
                      {t.title && <p className="font-medium text-slate-900">{t.title}</p>}
                      <p className="text-sm text-slate-700 whitespace-pre-wrap">{t.body}</p>
                      <p className="text-xs text-slate-500">
                        {t.authorDisplayName} · {formatDate(t.createdAt)}
                      </p>
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => decide(t.id, 'APPROVE')}>
                          Approve
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => decide(t.id, 'REJECT')}>
                          Reject
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
