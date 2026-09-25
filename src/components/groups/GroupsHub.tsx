'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Users, Plus, LogIn, ArrowLeft, Copy, Trash2, Megaphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { formatDate } from '@/lib/utils'

type MyGroup = { id: string; name: string; description: string | null; inviteCode: string; memberCount: number; role: 'OWNER' | 'MEMBER' }
type GroupComment = { id: string; content: string; author: string; createdAt: string }
type GroupPost = { id: string; content: string; author: string; createdAt: string; comments: GroupComment[] }
type GroupDetail = { id: string; name: string; description: string | null; inviteCode: string; isOwner: boolean; memberCount: number; posts: GroupPost[] }

/** Community Groups -- WhatsApp-style, private by default, available on every plan. */
export function GroupsHub() {
  const [tab, setTab] = useState('mine')
  const [groups, setGroups] = useState<MyGroup[] | null>(null)
  const [selected, setSelected] = useState<GroupDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [creating, setCreating] = useState(false)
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

  async function createGroup(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setCreating(true)
    try {
      const res = await fetch('/api/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: description || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error ?? 'Could not create that group.'); return }
      setName(''); setDescription('')
      await loadGroups()
      setTab('mine')
      openGroup(data.group.id)
    } finally {
      setCreating(false)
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
    )
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Groups</h1>
        <p className="text-slate-500 mt-1">Private, member-run groups -- create your own or join with an invite code.</p>
      </div>

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="mine">My groups</TabsTrigger>
          <TabsTrigger value="create"><Plus className="w-3.5 h-3.5 mr-1 inline" />Create</TabsTrigger>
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

        <TabsContent value="create">
          <Card className="mt-4">
            <CardContent className="p-6">
              <form onSubmit={createGroup} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="group-name">Group name</Label>
                  <Input id="group-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="group-desc">Description (optional)</Label>
                  <Textarea id="group-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={500} />
                </div>
                <Button type="submit" disabled={creating || !name.trim()}>
                  {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create group'}
                </Button>
              </form>
            </CardContent>
          </Card>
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
