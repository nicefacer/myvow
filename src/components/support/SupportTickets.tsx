'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { Loader2, LifeBuoy, MessageCircle, Send, Hand, CheckCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { formatDate } from '@/lib/utils'
import { LiveChatButton } from '@/components/help/LiveChat'
import Link from 'next/link'
import { SupportAIChat } from '@/components/support/SupportAIChat'
import type { Plan } from '@/lib/plans'

/** Light polling while a thread is open, for a near-live feel without a websocket. */
const THREAD_POLL_MS = 5000

type TicketSummary = {
  id: string
  subject: string
  category: string | null
  status: 'OPEN' | 'PENDING' | 'ANSWERED' | 'CLOSED'
  priority: 'NORMAL' | 'PRIORITY'
  createdAt: string
  updatedAt: string
  _count: { messages: number }
  user?: { displayName: string | null; email: string }
  claimedByUserId?: string | null
  claimedBy?: { displayName: string | null } | null
}

type Message = {
  id: string
  body: string
  isStaff: boolean
  createdAt: string
  author: { displayName: string | null }
}

type TicketDetail = {
  id: string
  subject: string
  category: string | null
  status: TicketSummary['status']
  priority: TicketSummary['priority']
  createdAt: string
  messages: Message[]
  claimedByUserId?: string | null
}

function statusVariant(status: TicketSummary['status']) {
  if (status === 'ANSWERED') return 'success' as const
  if (status === 'CLOSED') return 'secondary' as const
  if (status === 'PENDING') return 'warning' as const
  return 'outline' as const
}

interface SupportTicketsProps {
  isStaff?: boolean
  currentPlan: Plan
  upgradeHref?: string
}

/**
 * Support tickets, shared by every role dashboard. Members submit a ticket
 * and follow the thread; staff additionally see the open queue and can
 * reply. The instant AI agent is on every plan; live chat with a person runs in
 * Chatwoot and is gated server-side by the 'support.livechat' feature.
 */
export function SupportTickets({ isStaff = false, currentPlan, upgradeHref }: SupportTicketsProps) {
  const [tab, setTab] = useState('mine')
  const [mine, setMine] = useState<TicketSummary[]>([])
  const [mineLoading, setMineLoading] = useState(true)
  const [queue, setQueue] = useState<TicketSummary[]>([])
  const [queueLoading, setQueueLoading] = useState(false)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<TicketDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [reply, setReply] = useState('')
  const [sending, setSending] = useState(false)

  const [subject, setSubject] = useState('')
  const [category, setCategory] = useState('')
  const [newBody, setNewBody] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')

  const loadMine = useCallback(async () => {
    setMineLoading(true)
    try {
      const res = await fetch('/api/support/tickets')
      const data = await res.json()
      setMine(data.tickets ?? [])
    } finally {
      setMineLoading(false)
    }
  }, [])

  const loadQueue = useCallback(async () => {
    setQueueLoading(true)
    try {
      const res = await fetch('/api/support/tickets?all=1')
      const data = await res.json()
      setQueue(data.tickets ?? [])
    } finally {
      setQueueLoading(false)
    }
  }, [])

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true)
    setSelectedId(id)
    try {
      const res = await fetch(`/api/support/tickets/${id}`)
      const data = await res.json()
      setDetail(data.ticket ?? null)
    } finally {
      setDetailLoading(false)
    }
  }, [])

  /** Same fetch as loadDetail, but silent -- no spinner flash on each poll. */
  const refreshDetailSilently = useCallback(async (id: string) => {
    const res = await fetch(`/api/support/tickets/${id}`)
    const data = await res.json().catch(() => ({}))
    if (data.ticket) setDetail(data.ticket)
  }, [])

  useEffect(() => {
    loadMine()
  }, [loadMine])

  useEffect(() => {
    if (tab === 'queue') loadQueue()
  }, [tab, loadQueue])

  async function createTicket(e: React.FormEvent) {
    e.preventDefault()
    setCreateError('')
    setCreating(true)
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject, category: category || undefined, body: newBody }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setCreateError(data.error ?? 'Could not submit your ticket.')
        return
      }
      setSubject('')
      setCategory('')
      setNewBody('')
      await loadMine()
      setTab('mine')
      loadDetail(data.ticket.id)
    } catch {
      setCreateError('Something went wrong. Please try again.')
    } finally {
      setCreating(false)
    }
  }

  async function sendReply() {
    if (!selectedId || !reply.trim()) return
    setSending(true)
    try {
      await fetch(`/api/support/tickets/${selectedId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: reply }),
      })
      setReply('')
      await loadDetail(selectedId)
      if (tab === 'queue') loadQueue()
      else loadMine()
    } finally {
      setSending(false)
    }
  }

  async function claimTicket() {
    if (!selectedId) return
    await fetch(`/api/support/tickets/${selectedId}/claim`, { method: 'POST' })
    await loadDetail(selectedId)
    loadQueue()
  }

  async function closeTicket() {
    if (!selectedId) return
    await fetch(`/api/support/tickets/${selectedId}/close`, { method: 'POST' })
    await loadDetail(selectedId)
    if (tab === 'queue') loadQueue()
    else loadMine()
  }

  // Light polling while a thread is open -- the "live chat" feel without a
  // websocket, per the roadmap's async-first real-time note.
  useEffect(() => {
    if (!selectedId) return
    const interval = setInterval(() => refreshDetailSilently(selectedId), THREAD_POLL_MS)
    return () => clearInterval(interval)
  }, [selectedId, refreshDetailSilently])

  function TicketList({ tickets, loading, showRequester }: { tickets: TicketSummary[]; loading: boolean; showRequester?: boolean }) {
    if (loading) {
      return (
        <div className="flex justify-center py-10">
          <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
        </div>
      )
    }
    if (tickets.length === 0) {
      return <p className="text-sm text-slate-500 py-6">Nothing here yet.</p>
    }
    return (
      <div className="grid gap-2 mt-4">
        {tickets.map((t) => (
          <button
            key={t.id}
            onClick={() => loadDetail(t.id)}
            className={`text-left rounded-xl border p-4 transition-colors ${
              selectedId === t.id ? 'border-plum-400 bg-plum-50' : 'border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium text-slate-900 truncate">{t.subject}</p>
              <div className="flex items-center gap-2 shrink-0">
                {t.priority === 'PRIORITY' && <Badge variant="warning">Priority</Badge>}
                <Badge variant={statusVariant(t.status)}>{t.status}</Badge>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {showRequester && t.user ? `${t.user.displayName ?? t.user.email} · ` : ''}
              {t.category ? `${t.category} · ` : ''}
              {formatDate(t.updatedAt)} · {t._count.messages} message
              {t._count.messages === 1 ? '' : 's'}
              {showRequester && t.claimedBy ? ` · claimed by ${t.claimedBy.displayName ?? 'staff'}` : ''}
            </p>
          </button>
        ))}
      </div>
    )
  }

  function ThreadView() {
    if (!selectedId) {
      return (
        <Card className="mt-4">
          <CardContent className="p-8 text-center text-sm text-slate-500">
            <MessageCircle className="w-6 h-6 mx-auto mb-2 text-slate-300" />
            Select a ticket to view the conversation.
          </CardContent>
        </Card>
      )
    }
    if (detailLoading || !detail) {
      return (
        <div className="flex justify-center py-10">
          <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
        </div>
      )
    }
    return (
      <Card className="mt-4">
        <CardContent className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-slate-900">{detail.subject}</p>
            <Badge variant={statusVariant(detail.status)}>{detail.status}</Badge>
          </div>
          {isStaff && detail.status !== 'CLOSED' && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={claimTicket}>
                <Hand className="w-3.5 h-3.5 mr-1.5" />
                {detail.claimedByUserId ? 'Re-claim' : 'Claim'}
              </Button>
              <Button size="sm" variant="outline" onClick={closeTicket}>
                <CheckCheck className="w-3.5 h-3.5 mr-1.5" />
                Close
              </Button>
            </div>
          )}
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {detail.messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl p-3 text-sm ${
                  m.isStaff ? 'bg-plum-50 border border-plum-100' : 'bg-slate-50 border border-slate-100'
                }`}
              >
                <p className="text-xs font-semibold text-slate-500 mb-1">
                  {m.isStaff ? 'MyVow Support' : m.author.displayName ?? 'You'}
                </p>
                <p className="whitespace-pre-wrap text-slate-700">{m.body}</p>
                <p className="text-[11px] text-slate-500 mt-1">{formatDate(m.createdAt)}</p>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <Textarea aria-label="Reply"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Write a reply…"
              rows={2}
              className="flex-1"
            />
            <Button onClick={sendReply} disabled={sending || !reply.trim()} className="shrink-0">
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Support</h1>
        <p className="text-slate-500 mt-1">
          {currentPlan === 'FREE'
            ? "Ticket and email support are available now; expect a reply within a couple of days."
            : 'You get faster, priority handling on your plan.'}
        </p>
      </div>

      {/* The instant AI agent is available to every plan; only real-time
          live chat with a human staff member is paid-gated below. */}
      <SupportAIChat
        onTicketOpened={() => {
          loadMine()
          setTab('mine')
        }}
      />

      {/* Live chat runs in Chatwoot (src/components/help/LiveChat.tsx). Who
          may open it is decided on the server by /api/support/live-chat,
          which follows the 'support.livechat' plan gate. */}
      <Card>
        <CardContent className="p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <LifeBuoy className="w-5 h-5 text-plum-500 shrink-0" />
            <div>
              <p className="font-medium text-slate-900">Live chat with a human</p>
              <p className="text-sm text-slate-500">
                Real-time chat with the MyVow support team. Also reachable by email, WhatsApp and
                Telegram -- see the <Link href="/help/contact" className="underline">Help Center</Link>.
              </p>
            </div>
          </div>
          <div className="sm:max-w-xs">
            <LiveChatButton upgradeHref={upgradeHref} />
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="mine">My tickets</TabsTrigger>
              <TabsTrigger value="new">New ticket</TabsTrigger>
              {isStaff && <TabsTrigger value="queue">Queue</TabsTrigger>}
            </TabsList>

            <TabsContent value="mine">
              <TicketList tickets={mine} loading={mineLoading} />
            </TabsContent>

            <TabsContent value="new">
              <Card className="mt-4">
                <CardContent className="p-6">
                  <form onSubmit={createTicket} className="space-y-4">
                    {createError && (
                      <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                        {createError}
                      </p>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor="ticket-subject">Subject</Label>
                      <Input
                        id="ticket-subject"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        required
                        maxLength={200}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ticket-category">Category (optional)</Label>
                      <Input
                        id="ticket-category"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        maxLength={60}
                        placeholder="Billing, Account, Technical…"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ticket-body">How can we help?</Label>
                      <Textarea
                        id="ticket-body"
                        value={newBody}
                        onChange={(e) => setNewBody(e.target.value)}
                        required
                        minLength={5}
                        rows={6}
                      />
                    </div>
                    <Button type="submit" disabled={creating}>
                      {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit ticket'}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </TabsContent>

            {isStaff && (
              <TabsContent value="queue">
                <TicketList tickets={queue} loading={queueLoading} showRequester />
              </TabsContent>
            )}
          </Tabs>
        </div>

        <div>
          <p className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-1">Conversation</p>
          <ThreadView />
        </div>
      </div>
    </div>
  )
}
