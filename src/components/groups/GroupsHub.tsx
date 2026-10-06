'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Users, FileText, LogIn, ArrowLeft, Copy, Trash2, Megaphone, MessageCircle, CheckCircle2, XCircle, Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { formatDate } from '@/lib/utils'
import { FeatureLock } from '@/components/plans/FeatureLock'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { MemberMenu, type GroupMember } from '@/components/chat/MemberMenu'
import type { Plan } from '@/lib/plans'
import { US_STATES, ONLINE_STATE } from '@/lib/groups/us-states'
import {
  PROGRAM_ACTIVITIES,
  PROGRAM_ACTIVITY_LABEL,
  GROUP_MODES,
  GROUP_MODE_LABEL,
  type ProgramActivity,
  type GroupApplicationMode,
} from '@/lib/groups/constants'

type MyGroup = { id: string; name: string; description: string | null; inviteCode: string; memberCount: number; role: 'OWNER' | 'MEMBER' }
type GroupComment = { id: string; content: string; author: string; createdAt: string }
type GroupPost = { id: string; content: string; author: string; createdAt: string; comments: GroupComment[] }
type GroupDetail = {
  id: string
  name: string
  description: string | null
  inviteCode: string
  isOwner: boolean
  memberCount: number
  friendsInGroup?: number
  conversationId?: string
  members?: GroupMember[]
  posts: GroupPost[]
}
type SharedFriendPost = { id: string; content: string; author: string; groupOnly: boolean; createdAt: string }
type SharedArticle = { id: string; title: string; slug: string; excerpt: string | null; author: string; groupOnly: boolean; publishedAt: string }
type SharedPosts = { friendPosts: SharedFriendPost[]; articles: SharedArticle[] }
type MyApplication = {
  id: string
  groupName: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  reviewNote: string | null
  createdAt: string
}

/**
 * Community Groups -- WhatsApp-style, private by default, available on every
 * plan for joining/posting. Slice 15a: *leading* a group now goes through a
 * paid (STANDER+) application instead of instant create (v1's `POST
 * /api/groups` now 409s) -- the "Apply" tab is FeatureLock-gated the same
 * way PrayerCirclesHub gates its whole surface.
 */
export function GroupsHub({ currentPlan, upgradeHref, basePath = '' }: { currentPlan: Plan; upgradeHref?: string; basePath?: string }) {
  const [tab, setTab] = useState('mine')
  const [groups, setGroups] = useState<MyGroup[] | null>(null)
  const [selected, setSelected] = useState<GroupDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [groupTab, setGroupTab] = useState('posts')
  const [dm, setDm] = useState<{ conversationId: string; name: string } | null>(null)
  const [shared, setShared] = useState<SharedPosts | null>(null)
  const selectedId = selected?.id ?? null

  const [joinCode, setJoinCode] = useState('')
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')

  const [postContent, setPostContent] = useState('')
  const [posting, setPosting] = useState(false)
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({})
  const [promoting, setPromoting] = useState(false)
  const [promoteMessage, setPromoteMessage] = useState('')
  const [pendingPromotionId, setPendingPromotionId] = useState<string | null>(null)
  const [payingTier, setPayingTier] = useState<string | null>(null)

  const loadGroups = useCallback(async () => {
    const res = await fetch('/api/groups')
    const data = await res.json()
    setGroups(data.groups ?? [])
  }, [])

  useEffect(() => { loadGroups() }, [loadGroups])
  // A different group (or none) starts on Posts with no 1:1 open.
  useEffect(() => { setGroupTab('posts'); setDm(null) }, [selectedId])
  // Slice 15c-2: friend posts + blog articles members tagged to this group.
  useEffect(() => {
    setShared(null)
    if (!selectedId) return
    let cancelled = false
    fetch(`/api/groups/${selectedId}/posts-tagged`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return
        setShared({
          friendPosts: Array.isArray(d?.friendPosts) ? d.friendPosts : [],
          articles: Array.isArray(d?.articles) ? d.articles : [],
        })
      })
      .catch(() => { if (!cancelled) setShared({ friendPosts: [], articles: [] }) })
    return () => { cancelled = true }
  }, [selectedId])

  async function openGroup(id: string) {
    setLoadingDetail(true)
    try {
      const res = await fetch(`/api/groups/${id}`)
      const data = await res.json()
      setSelected(data.group ?? null)
    } finally {
      setLoadingDetail(false)
    }
  }

  async function joinGroup(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setJoining(true)
    try {
      const res = await fetch('/api/groups/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteCode: joinCode.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error ?? 'Could not join that group.'); return }
      setJoinCode('')
      await loadGroups()
      setTab('mine')
      openGroup(data.group.id)
    } finally {
      setJoining(false)
    }
  }

  async function submitPost() {
    if (!selected || !postContent.trim()) return
    setPosting(true)
    try {
      await fetch(`/api/groups/${selected.id}/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: postContent }),
      })
      setPostContent('')
      openGroup(selected.id)
    } finally {
      setPosting(false)
    }
  }

  async function submitComment(postId: string) {
    if (!selected) return
    const content = (commentDrafts[postId] ?? '').trim()
    if (!content) return
    await fetch(`/api/groups/${selected.id}/posts/${postId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    })
    setCommentDrafts((d) => ({ ...d, [postId]: '' }))
    openGroup(selected.id)
  }

  async function deleteGroup() {
    if (!selected) return
    if (!confirm(`Delete "${selected.name}" for everyone? This cannot be undone.`)) return
    await fetch(`/api/groups/${selected.id}`, { method: 'DELETE' })
    setSelected(null)
    loadGroups()
  }

  async function leaveGroup() {
    if (!selected) return
    await fetch(`/api/groups/${selected.id}/leave`, { method: 'POST' })
    setSelected(null)
    loadGroups()
  }

  /**
   * "Promote a group online+offline" (Slice 4 item 4): reuses the same
   * pay-per-listing PromotionRequest spine as Events/Programs (Slice 2).
   * Submits the inquiry, then immediately starts the Standard-tier Stripe
   * checkout -- an admin still reviews before it goes live either way.
   */
  async function promoteGroup() {
    if (!selected) return
    setPromoting(true)
    setPromoteMessage('')
    try {
      const promoRes = await fetch('/api/promotions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: 'GROUP',
          groupId: selected.id,
          title: selected.name,
          description: selected.description || `${selected.name} -- a MyVow community group.`,
        }),
      })
      const promoData = await promoRes.json().catch(() => ({}))
      if (!promoRes.ok) {
        setPromoteMessage(promoData.error ?? 'Could not submit this group for promotion.')
        return
      }
      setPendingPromotionId(promoData.promotion.id)
      setPromoteMessage('Submitted for review. An admin will approve it, then check status below to pay.')
    } finally {
      setPromoting(false)
    }
  }

  /** Re-checks whether the admin has approved the pending promotion yet. */
  async function checkPromotionStatus() {
    const res = await fetch('/api/promotions?mine=1')
    const data = await res.json().catch(() => ({}))
    const match = (data.promotions ?? []).find(
      (p: { id: string; entityType: string; entityId: string }) =>
        p.entityType === 'GROUP' && p.entityId === selected?.id
    )
    if (!match) return
    setPendingPromotionId(match.id)
    setPromoteMessage(
      match.status === 'APPROVED'
        ? 'Approved! Choose a fee tier below to go live.'
        : `Status: ${match.status.replace('_', ' ')}.`
    )
  }

  async function payForGroupPromotion(feeTier: 'STANDARD' | 'FEATURED') {
    if (!pendingPromotionId) return
    setPayingTier(feeTier)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'promotion', promotionRequestId: pendingPromotionId, feeTier }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.url) {
        window.location.href = data.url
      } else if (data.error) {
        setPromoteMessage(data.error)
      }
    } finally {
      setPayingTier(null)
    }
  }

  if (selected) {
    return (
      <div className="space-y-4 max-w-3xl">
        <button type="button" onClick={() => setSelected(null)} className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-plum-800">
          <ArrowLeft className="w-4 h-4" /> My groups
        </button>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-xl font-bold text-mv-plum">{selected.name}</h2>
            {selected.description && <p className="text-sm text-slate-600">{selected.description}</p>}
            <p className="text-xs text-slate-400 mt-1 flex items-center gap-1"><Users className="w-3.5 h-3.5" /> {selected.memberCount} members</p>
            {typeof selected.friendsInGroup === 'number' && selected.friendsInGroup > 0 && (
              <p className="text-xs text-mv-leaf mt-1" data-testid="friends-in-group">
                {selected.friendsInGroup} of your friends {selected.friendsInGroup === 1 ? 'is' : 'are'} here
              </p>
            )}
          </div>
          {selected.isOwner ? (
            <Button variant="outline" size="sm" onClick={deleteGroup} className="text-red-600 border-red-200 hover:bg-red-50">
              <Trash2 className="w-3.5 h-3.5 mr-1.5" /> Delete group
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={leaveGroup}>Leave group</Button>
          )}
        </div>
        <Card>
          <CardContent className="p-4 flex items-center gap-2">
            <code className="text-sm bg-slate-100 px-2 py-1 rounded flex-1">{selected.inviteCode}</code>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => navigator.clipboard?.writeText(selected.inviteCode)}
            >
              <Copy className="w-4 h-4" />
            </Button>
          </CardContent>
        </Card>

        {selected.isOwner && (
          <Card>
            <CardContent className="p-4 space-y-3">
              <p className="text-sm font-medium text-slate-700 flex items-center gap-1.5">
                <Megaphone className="w-4 h-4 text-plum-500" /> Promote this group online + offline
              </p>
              {promoteMessage && <p className="text-sm text-slate-600">{promoteMessage}</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={promoteGroup} disabled={promoting}>
                  {promoting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit for promotion'}
                </Button>
                {pendingPromotionId && (
                  <Button size="sm" variant="ghost" onClick={checkPromotionStatus}>
                    Check status
                  </Button>
                )}
                {pendingPromotionId && (
                  <>
                    <Button size="sm" disabled={payingTier !== null} onClick={() => payForGroupPromotion('STANDARD')}>
                      {payingTier === 'STANDARD' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Pay $25 · Standard'}
                    </Button>
                    <Button size="sm" disabled={payingTier !== null} onClick={() => payForGroupPromotion('FEATURED')}>
                      {payingTier === 'FEATURED' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Pay $75 · Featured'}
                    </Button>
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        <Tabs value={groupTab} onValueChange={setGroupTab}>
          <TabsList>
            <TabsTrigger value="posts">Posts</TabsTrigger>
            <TabsTrigger value="chat"><MessageCircle className="w-3.5 h-3.5 mr-1 inline" />Chat</TabsTrigger>
            <TabsTrigger value="members"><Users className="w-3.5 h-3.5 mr-1 inline" />Members</TabsTrigger>
          </TabsList>

          <TabsContent value="posts">
        <div className="space-y-4">
        {shared && (shared.friendPosts.length > 0 || shared.articles.length > 0) && (
          <section className="space-y-3" aria-label="Shared posts">
            <h3 className="text-sm font-semibold text-slate-700">Shared posts</h3>
            {shared.friendPosts.map((fp) => (
              <Card key={`fp-${fp.id}`}>
                <CardContent className="p-4 space-y-1">
                  <p className="text-sm text-slate-700 whitespace-pre-wrap line-clamp-4">{fp.content}</p>
                  <p className="text-xs text-slate-400">{fp.author} · {formatDate(fp.createdAt)}</p>
                </CardContent>
              </Card>
            ))}
            {shared.articles.map((a) => (
              <Card key={`a-${a.id}`}>
                <CardContent className="p-4 space-y-1">
                  <a href={`${basePath}/blog/${a.slug}`} className="font-semibold text-slate-900 hover:text-plum-800">{a.title}</a>
                  {a.excerpt && <p className="text-sm text-slate-600 line-clamp-2">{a.excerpt}</p>}
                  <p className="text-xs text-slate-400">{a.author} · {formatDate(a.publishedAt)}</p>
                </CardContent>
              </Card>
            ))}
          </section>
        )}
        <Card>
          <CardContent className="p-5 space-y-3">
            <Textarea value={postContent} onChange={(e) => setPostContent(e.target.value)} placeholder="Share something with the group…" rows={3} />
            <Button onClick={submitPost} disabled={posting || !postContent.trim()} size="sm">
              {posting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Post'}
            </Button>
          </CardContent>
        </Card>

        <div className="space-y-4">
          {selected.posts.length === 0 ? (
            <p className="text-sm text-slate-500">No posts yet -- be the first to share.</p>
          ) : (
            selected.posts.map((p) => (
              <Card key={p.id}>
                <CardContent className="p-4 space-y-3">
                  <p className="text-sm text-slate-700 whitespace-pre-wrap">{p.content}</p>
                  <p className="text-xs text-slate-400">{p.author} · {formatDate(p.createdAt)}</p>
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    {p.comments.map((c) => (
                      <div key={c.id} className="text-sm">
                        <span className="font-medium text-slate-800">{c.author}: </span>
                        <span className="text-slate-600">{c.content}</span>
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <input
                        value={commentDrafts[p.id] ?? ''}
                        onChange={(e) => setCommentDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                        placeholder="Reply…"
                        className="flex-1 text-sm rounded-lg border border-slate-200 px-3 py-1.5"
                      />
                      <Button size="sm" variant="outline" onClick={() => submitComment(p.id)}>Reply</Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
        </div>
          </TabsContent>

          <TabsContent value="chat">
            {selected.conversationId ? (
              <ChatPanel
                conversationId={selected.conversationId}
                currentUserId={selected.members?.find((m) => m.isMe)?.userId}
              />
            ) : (
              <p className="text-sm text-slate-500 py-4">Chat is not available for this group yet.</p>
            )}
          </TabsContent>

          <TabsContent value="members">
            {dm ? (
              <div className="space-y-3">
                <button type="button" onClick={() => setDm(null)} className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-plum-800">
                  <ArrowLeft className="w-4 h-4" /> Members
                </button>
                <p className="font-medium text-slate-900">{dm.name}</p>
                <ChatPanel conversationId={dm.conversationId} currentUserId={selected.members?.find((m) => m.isMe)?.userId} />
              </div>
            ) : (
              <Card>
                <CardContent className="p-2 divide-y divide-slate-100">
                  {(selected.members ?? []).map((m) => (
                    <div key={m.userId} className="flex items-center justify-between px-3 py-2">
                      <p className="text-sm text-slate-800">
                        {m.name}{m.isMe ? ' (you)' : ''}
                        {m.role === 'OWNER' && <span className="ml-2 text-xs text-slate-400">Owner</span>}
                      </p>
                      <MemberMenu
                        groupId={selected.id}
                        member={m}
                        canRemove={selected.isOwner && m.role !== 'OWNER'}
                        onMessage={(conversationId, member) => setDm({ conversationId, name: member.name })}
                        onBlocked={() => openGroup(selected.id)}
                        onRemoved={() => { openGroup(selected.id); loadGroups() }}
                      />
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </TabsContent>
        </Tabs>
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Groups</h1>
        <p className="text-slate-500 mt-1">Private, member-run groups -- apply to lead a group or join with an invite code.</p>
      </div>

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="mine">My groups</TabsTrigger>
          <TabsTrigger value="apply"><FileText className="w-3.5 h-3.5 mr-1 inline" />Apply to lead a group</TabsTrigger>
          <TabsTrigger value="join"><LogIn className="w-3.5 h-3.5 mr-1 inline" />Join</TabsTrigger>
        </TabsList>

        <TabsContent value="mine">
          {groups === null ? (
            <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-plum-400" /></div>
          ) : groups.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">You haven&apos;t joined or created a group yet.</p>
          ) : (
            <div className="grid gap-3 mt-4">
              {groups.map((g) => (
                <Card key={g.id}>
                  <CardContent className="p-4 flex items-center justify-between">
                    <div>
                      <p className="font-medium text-slate-900">{g.name}</p>
                      <p className="text-xs text-slate-500 flex items-center gap-1"><Users className="w-3.5 h-3.5" /> {g.memberCount} members{g.role === 'OWNER' ? ' · you own this group' : ''}</p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => openGroup(g.id)} disabled={loadingDetail}>
                      Open
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="apply">
          <div className="mt-4">
            <FeatureLock
              plan={currentPlan}
              feature="community_groups"
              upgradeHref={upgradeHref}
              reason="Leading a group is a Covenant Stander feature -- apply and an admin will review it."
            >
              <GroupApplicationPanel />
            </FeatureLock>
          </div>
        </TabsContent>

        <TabsContent value="join">
          <Card className="mt-4">
            <CardContent className="p-6">
              <form onSubmit={joinGroup} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-code">Invite code</Label>
                  <Input id="invite-code" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} required placeholder="Paste the code someone shared with you" />
                </div>
                <Button type="submit" disabled={joining || !joinCode.trim()}>
                  {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Join group'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}

const STATUS_BADGE: Record<MyApplication['status'], { variant: 'secondary' | 'success' | 'destructive'; icon: React.ReactNode }> = {
  PENDING: { variant: 'secondary', icon: <Clock className="w-3 h-3" /> },
  APPROVED: { variant: 'success', icon: <CheckCircle2 className="w-3 h-3" /> },
  REJECTED: { variant: 'destructive', icon: <XCircle className="w-3 h-3" /> },
}

/**
 * The leader-application form (Slice 15a Task 4). Rendered inside FeatureLock
 * by GroupsHub, so it only mounts for a STANDER+ caller. Posts to
 * `/api/groups/applications` -- the same paid gate applies server-side too
 * (belt-and-suspenders, since a plan can lapse between page load and
 * submit). Also lists the caller's own applications + status via the
 * matching GET.
 */
function GroupApplicationPanel() {
  const [applications, setApplications] = useState<MyApplication[] | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const [groupName, setGroupName] = useState('')
  const [description, setDescription] = useState('')
  const [mode, setMode] = useState<GroupApplicationMode>('ONLINE')
  const [addressLine, setAddressLine] = useState('')
  const [zip, setZip] = useState('')
  const [stateCode, setStateCode] = useState('')
  const [meetingSchedule, setMeetingSchedule] = useState('')
  const [meetingTimezone, setMeetingTimezone] = useState('')
  const [contactInfo, setContactInfo] = useState('')
  const [attestedMemberCount, setAttestedMemberCount] = useState('5')
  const [attestationAccepted, setAttestationAccepted] = useState(false)
  const [activities, setActivities] = useState<ProgramActivity[]>([])

  const loadApplications = useCallback(async () => {
    const res = await fetch('/api/groups/applications')
    const data = await res.json().catch(() => ({}))
    setApplications(data.applications ?? [])
  }, [])

  useEffect(() => { loadApplications() }, [loadApplications])

  function toggleActivity(activity: ProgramActivity) {
    setActivities((prev) => (prev.includes(activity) ? prev.filter((a) => a !== activity) : [...prev, activity]))
  }

  async function submitApplication(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')
    setSubmitted(false)
    setSubmitting(true)
    try {
      const res = await fetch('/api/groups/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          groupName,
          description,
          mode,
          addressLine: mode === 'ONLINE' ? '' : addressLine,
          zip,
          state: stateCode,
          meetingSchedule,
          meetingTimezone: meetingTimezone || undefined,
          contactInfo: contactInfo || undefined,
          attestedMemberCount: Number(attestedMemberCount),
          attestationAccepted,
          programActivities: activities,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setFormError(data.error ?? 'Could not submit this application.')
        return
      }
      setSubmitted(true)
      setGroupName(''); setDescription(''); setAddressLine(''); setZip(''); setStateCode('')
      setMeetingSchedule(''); setMeetingTimezone(''); setContactInfo('')
      setAttestedMemberCount('5'); setAttestationAccepted(false); setActivities([])
      await loadApplications()
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmit =
    groupName.trim() &&
    description.trim() &&
    zip.trim() &&
    stateCode &&
    meetingSchedule.trim() &&
    Number(attestedMemberCount) >= 5 &&
    attestationAccepted &&
    activities.length > 0 &&
    (mode === 'ONLINE' || addressLine.trim())

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="p-6">
          <form onSubmit={submitApplication} className="space-y-4">
            <p className="text-sm text-slate-500">
              Apply to lead a new group. An admin reviews every application before it goes live.
            </p>
            {formError && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{formError}</p>}
            {submitted && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-3">Application submitted -- an admin will review it soon.</p>}

            <div className="space-y-1.5">
              <Label htmlFor="app-group-name">Group name</Label>
              <Input id="app-group-name" value={groupName} onChange={(e) => setGroupName(e.target.value)} required maxLength={120} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="app-description">Description</Label>
              <Textarea id="app-description" value={description} onChange={(e) => setDescription(e.target.value)} required rows={3} maxLength={2000} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="app-mode">Meeting mode</Label>
              <select
                id="app-mode"
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                value={mode}
                onChange={(e) => setMode(e.target.value as GroupApplicationMode)}
              >
                {GROUP_MODES.map((m) => (
                  <option key={m} value={m}>{GROUP_MODE_LABEL[m]}</option>
                ))}
              </select>
            </div>

            {mode !== 'ONLINE' && (
              <div className="space-y-1.5">
                <Label htmlFor="app-address">Venue address</Label>
                <Input id="app-address" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} required maxLength={200} placeholder="Street address, city" />
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="app-zip">ZIP code</Label>
                <Input id="app-zip" value={zip} onChange={(e) => setZip(e.target.value)} required maxLength={5} placeholder="90210" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-state">State</Label>
                <select
                  id="app-state"
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm h-10"
                  value={stateCode}
                  onChange={(e) => setStateCode(e.target.value)}
                  required
                >
                  <option value="">Select a state…</option>
                  <option value={ONLINE_STATE}>Online (no physical venue)</option>
                  {US_STATES.map((s) => (
                    <option key={s.code} value={s.code}>{s.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="app-schedule">Meeting schedule</Label>
                <Input id="app-schedule" value={meetingSchedule} onChange={(e) => setMeetingSchedule(e.target.value)} required maxLength={200} placeholder="Tuesdays 7pm" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-timezone">Time zone (optional)</Label>
                <Input id="app-timezone" value={meetingTimezone} onChange={(e) => setMeetingTimezone(e.target.value)} maxLength={80} placeholder="America/Chicago" />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="app-contact">Contact info</Label>
              <Input id="app-contact" value={contactInfo} onChange={(e) => setContactInfo(e.target.value)} maxLength={200} placeholder="How members reach you -- email or phone" />
              <p className="text-xs text-slate-500">This may be shown publicly in the group directory.</p>
            </div>

            <div className="space-y-1.5">
              <Label>Program activities</Label>
              <div className="grid grid-cols-2 gap-2">
                {PROGRAM_ACTIVITIES.map((activity) => (
                  <label key={activity} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={activities.includes(activity)}
                      onChange={() => toggleActivity(activity)}
                    />
                    {PROGRAM_ACTIVITY_LABEL[activity]}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="app-member-count">Attested member count</Label>
              <Input
                id="app-member-count"
                type="number"
                min={5}
                value={attestedMemberCount}
                onChange={(e) => setAttestedMemberCount(e.target.value)}
                required
              />
              <p className="text-xs text-slate-400">At least 5 members. No names or other member details are collected here.</p>
            </div>

            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={attestationAccepted}
                onChange={(e) => setAttestationAccepted(e.target.checked)}
              />
              I attest that this group has at least {Math.max(5, Number(attestedMemberCount) || 5)} members and the information above is accurate.
            </label>

            <Button type="submit" disabled={submitting || !canSubmit}>
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit application'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-700">My applications</h3>
        {applications === null ? (
          <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-plum-400" /></div>
        ) : applications.length === 0 ? (
          <p className="text-sm text-slate-500">You haven&apos;t applied to lead a group yet.</p>
        ) : (
          <div className="grid gap-2">
            {applications.map((a) => (
              <Card key={a.id}>
                <CardContent className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">{a.groupName}</p>
                    <p className="text-xs text-slate-400">{formatDate(a.createdAt)}</p>
                    {a.status === 'REJECTED' && a.reviewNote && (
                      <p className="text-xs text-red-600 mt-1">{a.reviewNote}</p>
                    )}
                  </div>
                  <Badge variant={STATUS_BADGE[a.status].variant} className="gap-1 shrink-0">
                    {STATUS_BADGE[a.status].icon}
                    {a.status}
                  </Badge>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
