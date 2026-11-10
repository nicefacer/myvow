'use client'

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import {
  Loader2, Heart, Repeat2, MessageCircle, UserPlus, UserCheck, Share2,
  Facebook, Send, Copy, Users, MessagesSquare, Compass, ArrowLeft,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { formatDate } from '@/lib/utils'
import { buildSmsInviteHref } from '@/lib/friends/sms-invite'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { GroupTagPicker, NO_GROUP_TAG, type GroupTag } from '@/components/groups/GroupTagPicker'

type FeedPost = {
  id: string
  content: string
  mediaUrl: string | null
  mediaType: string | null
  author: string
  authorId: string
  createdAt: string
  likeCount: number
  repostCount: number
  commentCount: number
  likedByMe: boolean
  taggedNames: string[]
  repostOf: { content: string; author: string } | null
}

type Person = { id: string; firstName: string; avatar: string | null }

type ConversationSummary = {
  id: string
  subject: string | null
  lastMessageAt: string
  participants: { userId: string; user: { firstName: string | null } }[]
  messages: { body: string; senderId: string; createdAt: string }[]
}

/**
 * Friends -- invite, follow/feed, chat, private groups & prayer circles
 * (linked out to their own dedicated pages, Slice 4 primitives reused
 * directly), and pay-for-a-friend (in the Shop cart). Available on every
 * plan; same content policy and moderation agent as The Village.
 */
export function FriendsHub({ basePath, currentUserId }: { basePath: string; currentUserId: string }) {
  const [tab, setTab] = useState('feed')

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Friends</h1>
        <p className="text-slate-500 mt-1">
          A trust-first support community, not a social network -- marriage/home, Christian, educative,
          wholesome content only. Off-policy content is auto-removed.
        </p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="feed">Feed</TabsTrigger>
          <TabsTrigger value="invite"><Share2 className="w-3.5 h-3.5 mr-1 inline" />Invite</TabsTrigger>
          <TabsTrigger value="discover"><Compass className="w-3.5 h-3.5 mr-1 inline" />Discover</TabsTrigger>
          <TabsTrigger value="chat"><MessagesSquare className="w-3.5 h-3.5 mr-1 inline" />Chat</TabsTrigger>
        </TabsList>

        <TabsContent value="feed"><FeedTab currentUserId={currentUserId} /></TabsContent>
        <TabsContent value="invite"><InviteTab /></TabsContent>
        <TabsContent value="discover"><DiscoverTab /></TabsContent>
        <TabsContent value="chat"><ChatTab currentUserId={currentUserId} /></TabsContent>
      </Tabs>

      <div className="grid grid-cols-2 gap-4">
        <Link href={`${basePath}/groups`}>
          <Card className="hover:shadow-md transition-shadow">
            <CardContent className="p-5 flex items-center gap-3">
              <Users className="w-5 h-5 text-plum-500" />
              <div>
                <p className="font-medium text-slate-900">Private groups</p>
                <p className="text-xs text-slate-500">Invite friends to a private discussion</p>
              </div>
            </CardContent>
          </Card>
        </Link>
        <Link href={`${basePath}/prayer-circles`}>
          <Card className="hover:shadow-md transition-shadow">
            <CardContent className="p-5 flex items-center gap-3">
              <Heart className="w-5 h-5 text-rose-500" />
              <div>
                <p className="font-medium text-slate-900">Prayer Circles</p>
                <p className="text-xs text-slate-500">Miracle Mirror only</p>
              </div>
            </CardContent>
          </Card>
        </Link>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
function FeedTab({ currentUserId }: { currentUserId: string }) {
  const [posts, setPosts] = useState<FeedPost[] | null>(null)
  const [content, setContent] = useState('')
  const [posting, setPosting] = useState(false)
  const [groupTag, setGroupTag] = useState<GroupTag>(NO_GROUP_TAG)
  const [postError, setPostError] = useState('')

  const load = useCallback(async () => {
    const res = await fetch('/api/friends/feed')
    const data = await res.json()
    setPosts(data.posts ?? [])
  }, [])

  useEffect(() => { load() }, [load])

  async function submitPost() {
    if (!content.trim()) return
    setPosting(true)
    setPostError('')
    try {
      const res = await fetch('/api/friends/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          groupTag.groupId
            ? { content, groupId: groupTag.groupId, groupOnly: groupTag.groupOnly }
            : { content }
        ),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setPostError(data.error ?? 'Could not share your post.')
        return
      }
      setContent('')
      setGroupTag(NO_GROUP_TAG)
      load()
    } finally {
      setPosting(false)
    }
  }

  async function toggleLike(post: FeedPost) {
    setPosts((prev) =>
      (prev ?? []).map((p) =>
        p.id === post.id ? { ...p, likedByMe: !p.likedByMe, likeCount: p.likeCount + (p.likedByMe ? -1 : 1) } : p
      )
    )
    await fetch(`/api/friends/posts/${post.id}/like`, { method: 'POST' })
  }

  async function repost(post: FeedPost) {
    await fetch(`/api/friends/posts/${post.id}/repost`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    load()
  }

  return (
    <div className="space-y-4 mt-4">
      <Card>
        <CardContent className="p-5 space-y-3">
          <Textarea aria-label="Share with your friends"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Share an encouragement, a win, or something educative with your friends…"
            rows={3}
          />
          <GroupTagPicker value={groupTag} onChange={setGroupTag} idPrefix="friend-post-group" />
          {postError && <p className="text-sm text-red-700">{postError}</p>}
          <Button size="sm" onClick={submitPost} disabled={posting || !content.trim()}>
            {posting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Post'}
          </Button>
        </CardContent>
      </Card>

      {posts === null ? (
        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-plum-400" /></div>
      ) : posts.length === 0 ? (
        <p className="text-sm text-slate-500 py-6">
          Nothing yet -- follow someone in Discover, or share the first post yourself.
        </p>
      ) : (
        posts.map((post) => (
          <Card key={post.id}>
            <CardContent className="p-5 space-y-3">
              {post.repostOf && (
                <p className="flex items-center gap-1.5 text-xs font-medium text-mv-leaf">
                  <Repeat2 className="w-3.5 h-3.5" /> Reposted from {post.repostOf.author}
                </p>
              )}
              <p className="text-sm text-slate-700 whitespace-pre-wrap">{post.content}</p>
              {post.repostOf?.content && (
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-sm text-slate-600 whitespace-pre-wrap">
                  {post.repostOf.content}
                </div>
              )}
              {post.mediaUrl && post.mediaType === 'IMAGE' && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={post.mediaUrl} alt="" className="rounded-xl max-h-80 object-cover" />
              )}
              {post.taggedNames.length > 0 && (
                <p className="text-xs text-slate-500">Tagged: {post.taggedNames.join(', ')}</p>
              )}
              <p className="text-xs text-slate-500">{post.author} · {formatDate(post.createdAt)}</p>
              <div className="flex items-center gap-4 text-xs text-slate-500 pt-1 border-t border-slate-100">
                <button onClick={() => toggleLike(post)} className={`flex items-center gap-1.5 pt-3 ${post.likedByMe ? 'text-mv-rose-ink' : ''}`}>
                  <Heart className={`w-4 h-4 ${post.likedByMe ? 'fill-mv-rose' : ''}`} /> {post.likeCount}
                </button>
                <button onClick={() => repost(post)} className="flex items-center gap-1.5 pt-3">
                  <Repeat2 className="w-4 h-4" /> {post.repostCount}
                </button>
                <span className="flex items-center gap-1.5 pt-3">
                  <MessageCircle className="w-4 h-4" /> {post.commentCount}
                </span>
              </div>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )
}

type AffiliateReward = {
  paidReferralCount: number
  rewardsGranted: number
  progressCurrent: number
  progressNeeded: number
  compUntil: string | null
  compActive: boolean
}

// ---------------------------------------------------------------------------
function InviteTab() {
  const [link, setLink] = useState<
    { url: string; clicks: number; conversions: number; reward: AffiliateReward } | null
  >(null)
  const [inviter, setInviter] = useState<{ id: string; name: string } | null>(null)

  useEffect(() => {
    fetch('/api/friends/referral').then((r) => r.json()).then((d) => setLink(d))
  }, [])

  useEffect(() => {
    fetch('/api/friends/invited-by')
      .then((r) => r.json())
      .then((d) => setInviter(d.invitedBy ?? null))
      .catch(() => setInviter(null))
  }, [])

  if (!link) {
    return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-plum-400" /></div>
  }

  const inviteText = 'Join me on MyVow -- a safe, Christian community for marriage restoration.'
  const encoded = encodeURIComponent(link.url)
  const text = encodeURIComponent(inviteText)
  const shareTargets = [
    { label: 'WhatsApp', icon: Send, href: `https://wa.me/?text=${text}%20${encoded}` },
    { label: 'Facebook', icon: Facebook, href: `https://www.facebook.com/sharer/sharer.php?u=${encoded}` },
    { label: 'X', icon: Share2, href: `https://twitter.com/intent/tweet?text=${text}&url=${encoded}` },
    { label: 'LinkedIn', icon: Share2, href: `https://www.linkedin.com/sharing/share-offsite/?url=${encoded}` },
  ]

  async function nativeShare() {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'MyVow', text: 'Join me on MyVow.', url: link!.url })
      } catch {
        /* cancelled */
      }
    }
  }

  async function pickContacts() {
    const nav = navigator as any
    if (nav.contacts?.select) {
      try {
        const contacts = await nav.contacts.select(['name', 'tel'], { multiple: true })
        // The Contact Picker API returns contacts for the page to use directly
        // (e.g. to prefill an SMS composer); MyVow does not transmit or store
        // picked contacts anywhere -- the numbers only ever feed the device's
        // own sms: link below, never a fetch/POST or a log statement.
        const numbers: string[] = (contacts ?? [])
          .map((c: any) => (Array.isArray(c.tel) ? c.tel.find((t: string) => !!t) : c.tel))
          .filter((n: unknown): n is string => typeof n === 'string' && n.trim().length > 0)

        if (numbers.length > 0) {
          window.location.href = buildSmsInviteHref(numbers, `${inviteText} ${link!.url}`)
        }
        // Unsupported, cancelled, or a pick with no phone numbers falls
        // through with no action here -- the existing "More..." Web Share /
        // copy-link button stays untouched as the manual fallback.
      } catch {
        /* cancelled or unsupported */
      }
    }
  }

  return (
    <div className="mt-4 space-y-4">
      <Card>
        <CardContent className="p-6 space-y-4">
          <p className="text-sm text-slate-600">
            Share your invite link -- when a friend joins and later upgrades to a paid ChatRestore plan,
            you earn an affiliate reward.
          </p>
          {inviter && (
            <p className="text-xs text-slate-500">Invited by {inviter.name}</p>
          )}
          <div className="flex items-center gap-2">
            <code className="text-sm bg-slate-100 px-3 py-2 rounded flex-1 truncate">{link.url}</code>
            <Button size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(link.url)}>
              <Copy className="w-4 h-4" />
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {shareTargets.map((t) => (
              <a key={t.label} href={t.href} target="_blank" rel="noreferrer">
                <Button size="sm" variant="outline"><t.icon className="w-3.5 h-3.5 mr-1.5" />{t.label}</Button>
              </a>
            ))}
            <Button size="sm" variant="outline" onClick={nativeShare}><Share2 className="w-3.5 h-3.5 mr-1.5" />More…</Button>
            <Button size="sm" variant="outline" onClick={pickContacts}><UserPlus className="w-3.5 h-3.5 mr-1.5" />From contacts</Button>
          </div>
          <p className="text-xs text-slate-500">{link.clicks} clicks · {link.conversions} joined</p>
        </CardContent>
      </Card>

      <AffiliateRewardCard reward={link.reward} />
    </div>
  )
}

/**
 * Affiliate reward progress (Slice 5, owner-confirmed 2026-09-25): every 10
 * distinct referred friends who upgrade to a paid ChatRestore plan earns 1
 * month free of Covenant Stander. Shows progress toward the next reward and
 * how many have already been granted.
 */
function AffiliateRewardCard({ reward }: { reward: AffiliateReward }) {
  const pct = Math.min(100, Math.round((reward.progressCurrent / reward.progressNeeded) * 100))

  return (
    <Card>
      <CardContent className="p-6 space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-slate-900">Affiliate reward</p>
          {reward.rewardsGranted > 0 && (
            <span className="text-xs font-medium text-mv-leaf">
              {reward.rewardsGranted} free {reward.rewardsGranted === 1 ? 'month' : 'months'} earned
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500">
          Every {reward.progressNeeded} friends who join and upgrade to a paid ChatRestore plan earns you
          1 month of Covenant Stander, free.
        </p>
        <div className="space-y-1">
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full bg-mv-leaf" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-slate-500">
            {reward.progressCurrent}/{reward.progressNeeded} paid referrals toward your next reward
          </p>
        </div>
        {reward.compActive && reward.compUntil && (
          <p className="text-xs text-mv-leaf">
            Your free Covenant Stander month is active through {formatDate(reward.compUntil)}.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
function DiscoverTab() {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    fetch('/api/friends/discover').then((r) => r.json()).then((d) => setPeople(d.people ?? []))
  }, [])

  async function follow(id: string) {
    setFollowingIds((prev) => new Set(prev).add(id))
    await fetch(`/api/friends/follow/${id}`, { method: 'POST' })
  }

  if (people === null) {
    return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-plum-400" /></div>
  }

  return (
    <div className="grid gap-3 mt-4">
      {people.length === 0 ? (
        <p className="text-sm text-slate-500">No new people to discover right now.</p>
      ) : (
        people.map((p) => (
          <Card key={p.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <p className="font-medium text-slate-900">{p.firstName}</p>
              <Button size="sm" variant={followingIds.has(p.id) ? 'outline' : 'default'} onClick={() => follow(p.id)} disabled={followingIds.has(p.id)}>
                {followingIds.has(p.id) ? <><UserCheck className="w-3.5 h-3.5 mr-1.5" />Following</> : <><UserPlus className="w-3.5 h-3.5 mr-1.5" />Follow</>}
              </Button>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
function ChatTab({ currentUserId }: { currentUserId: string }) {
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null)
  const [selected, setSelected] = useState<ConversationSummary | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/friends/chat')
    const data = await res.json()
    setConversations(data.conversations ?? [])
  }, [])

  useEffect(() => { load() }, [load])

  function otherNames(c: ConversationSummary) {
    return c.participants.filter((p) => p.userId !== currentUserId).map((p) => p.user.firstName ?? 'A friend').join(', ')
  }

  if (conversations === null) {
    return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-plum-400" /></div>
  }

  if (selected) {
    return (
      <div className="mt-4 space-y-3">
        <button onClick={() => setSelected(null)} className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-plum-800">
          <ArrowLeft className="w-4 h-4" /> All chats
        </button>
        <p className="font-medium text-slate-900">{otherNames(selected)}</p>
        {/* Slice 15b: text, photo/video and voice via the unified conversations API. */}
        <ChatPanel conversationId={selected.id} currentUserId={currentUserId} />
      </div>
    )
  }

  return (
    <div className="grid gap-3 mt-4">
      {conversations.length === 0 ? (
        <p className="text-sm text-slate-500">No conversations yet -- follow someone in Discover and say hello.</p>
      ) : (
        conversations.map((c) => (
          <Card key={c.id} className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setSelected(c)}>
            <CardContent className="p-4">
              <p className="font-medium text-slate-900">{otherNames(c)}</p>
              <p className="text-sm text-slate-500 line-clamp-1">{c.messages[0]?.body ?? ''}</p>
              <p className="text-xs text-slate-500 mt-1">{formatDate(c.lastMessageAt)}</p>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )
}
