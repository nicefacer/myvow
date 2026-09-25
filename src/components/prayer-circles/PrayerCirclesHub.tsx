'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, HeartHandshake, Users, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { formatDate } from '@/lib/utils'
import { FeatureLock } from '@/components/plans/FeatureLock'
import type { Plan } from '@/lib/plans'

type CircleSummary = {
  id: string
  name: string
  description: string
  leaderName: string
  memberCount: number
  isMember: boolean
}

type CirclePost = { id: string; content: string; createdAt: string; authorFirstName: string }
type CircleDetail = { id: string; name: string; description: string; leaderName: string; posts: CirclePost[] }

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
          <HeartHandshake className="w-6 h-6 text-mv-rose" />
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
      const res = await fetch(`/api/prayer-circles/${selected.id}`)
      const data = await res.json()
      setSelected(data.circle ?? null)
    } finally {
      setPosting(false)
    }
  }

  if (selected) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setSelected(null)}
          className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-plum-800"
        >
          <ArrowLeft className="w-4 h-4" /> All circles
        </button>
        <div>
          <h2 className="text-xl font-bold text-mv-plum">{selected.name}</h2>
          <p className="text-sm text-slate-500">Led by {selected.leaderName}</p>
          <p className="text-sm text-slate-600 mt-2">{selected.description}</p>
        </div>
        <Card>
          <CardContent className="p-5 space-y-3">
            <Textarea
              value={postContent}
              onChange={(e) => setPostContent(e.target.value)}
              placeholder="Share a prayer request with your circle…"
              rows={3}
            />
            <Button onClick={submitPost} disabled={posting || !postContent.trim()} size="sm">
              {posting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Share'}
            </Button>
          </CardContent>
        </Card>
        <div className="space-y-3">
          {selected.posts.length === 0 ? (
            <p className="text-sm text-slate-500">No prayer requests yet -- be the first to share.</p>
          ) : (
            selected.posts.map((p) => (
              <Card key={p.id}>
                <CardContent className="p-4">
                  <p className="text-sm text-slate-700 whitespace-pre-wrap">{p.content}</p>
                  <p className="text-xs text-slate-400 mt-2">{p.authorFirstName} · {formatDate(p.createdAt)}</p>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </div>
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
              <span className="flex items-center gap-1 text-xs text-slate-400">
                <Users className="w-3.5 h-3.5" /> {c.memberCount}
              </span>
            </div>
            <p className="text-sm text-slate-600">{c.description}</p>
            <p className="text-xs text-slate-400">Led by {c.leaderName}</p>
            {c.isMember ? (
              <Button size="sm" variant="outline" onClick={() => openCircle(c)} disabled={loadingDetail}>
                {loadingDetail ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Open circle'}
              </Button>
            ) : (
              <Button size="sm" onClick={() => join(c.id)} disabled={joiningId === c.id}>
                {joiningId === c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Join circle'}
              </Button>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
