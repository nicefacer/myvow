'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle,
  ArrowUp,
  BookOpenText,
  CalendarClock,
  Check,
  ChevronDown,
  Compass,
  FolderOpen,
  Image as ImageIcon,
  Library,
  LifeBuoy,
  Loader2,
  LogOut,
  MessageSquarePlus,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plug,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { API_PRICING, type ApiPrice } from '@/lib/pricing'
import { WORKSPACE_NAV, type WorkspaceIcon } from '@/lib/chatrestore/workspace'
import { mainSiteHref } from '@/lib/site-urls'
import { shouldLockForCrisis } from '@/lib/crisis-lock'
import { ChatGateError, gateRedirect } from '@/lib/chat-gate-client'
import { CrisisLock } from '@/components/chatrestore/CrisisLock'

/**
 * The six sidebar surfaces, now real.
 *
 * They used to render disabled with a "Soon" pill and link nowhere, because
 * nothing served them and a nav item that 404s costs more trust than one
 * admitting it is not ready. All six are pages now, so the nav links to them.
 *
 * The definition lives in src/lib/chatrestore/workspace.ts, shared with
 * WorkspaceShell -- the frame those pages wear -- so the chat sidebar and the
 * pages cannot disagree about what the workspace contains. `status` carries
 * the remaining honesty: Collections, Projects and Connectors serve real data,
 * while Images, Vibe Koda and Plan are built and readable but wait on a weight
 * that is still training, and keep the pill to say so.
 */
const NAV_ICONS: Record<WorkspaceIcon, typeof ImageIcon> = {
  ImageIcon,
  Library,
  FolderOpen,
  Plug,
  Wand2,
  CalendarClock,
}

/** Roles that are shown the way back to the admin back office. */
const REPORTING_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

/**
 * The weights the picker offers: the ones meant to be chosen, plus whatever
 * this conversation is already on.
 *
 * The triage weight is internal routing, so a member must not be able to pick
 * it. But a conversation started before a weight was withdrawn still carries
 * its id, and a <select> whose value matches no <option> renders blank -- so
 * the current one is appended when it is not otherwise on the list.
 */
function modelOptions(current: string): ApiPrice[] {
  const selectable = API_PRICING.filter((m) => m.userFacing)
  if (selectable.some((m) => m.model === current)) return selectable
  return [...selectable, ...API_PRICING.filter((m) => m.model === current)]
}

/** The chat list, narrowed by the sidebar search box. */
function matching(conversations: ConversationSummary[], query: string): ConversationSummary[] {
  const q = query.trim().toLowerCase()
  return q ? conversations.filter((c) => c.title.toLowerCase().includes(q)) : conversations
}

/* ===========================================================================
   Types
   =========================================================================== */

export interface WorkspaceUser {
  id: string
  firstName: string
  lastName: string
  email: string
  tier: string
  /**
   * The account's role, used only to decide whether the way back to the admin
   * back office is offered. Read from the database by the page, never from a
   * token: this is a link, so a wrong value here offers a door that answers
   * 403 rather than opening one, but offering it at all is a claim about who
   * someone is and should come from the same place every other such claim does.
   */
  role: string
}

interface ConversationSummary {
  id: string
  title: string
  model: string
  mode: string
  pinned: boolean
  updatedAt: string
}

/** The structured object the orchestrator returns for an assistant turn. */
interface StructuredResponse {
  acknowledgement?: string
  situation_summary?: string
  confirmed_facts?: string[]
  important_unknowns?: string[]
  risk_level?: 'low' | 'moderate' | 'high' | 'urgent'
  immediate_grounding_action?: string
  next_steps?: string[]
  avoid_actions?: string[]
  biblical_principle?: string
  scripture_references?: string[]
  scripture_explanation?: string
  practical_assignment?: string
  personalised_prayer?: string
  follow_up_questions?: string[]
  human_escalation?: { required?: boolean; category?: string | null; reason?: string | null }
  upgrade_required?: boolean
}

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  structured?: StructuredResponse | null
}

const MODES = [
  { id: 'NORMAL', label: 'Standard guidance' },
  { id: 'PREPARATION', label: 'Preparing for a conversation' },
  { id: 'BOUNDARY', label: 'Setting a boundary' },
  { id: 'DECISION', label: 'Weighing a decision' },
] as const

const STARTERS = [
  { icon: Compass, text: 'My husband has moved out and I do not know what to do first.' },
  { icon: Shield, text: 'How do I set a boundary without giving up on my marriage?' },
  { icon: BookOpenText, text: 'What does Scripture say about standing for a marriage alone?' },
  { icon: Sparkles, text: 'Help me prepare for a hard conversation this weekend.' },
]

const RISK_STYLE: Record<string, string> = {
  low: 'bg-emerald-500/15 text-emerald-300',
  moderate: 'bg-amber-500/15 text-amber-300',
  high: 'bg-orange-500/15 text-orange-300',
  urgent: 'bg-red-500/15 text-red-300',
}

/* ===========================================================================
   Workspace
   =========================================================================== */

/**
 * Whether a response is the server's refusal to read closed counseling
 * (src/lib/closed-conversation.ts). The routes send 423 with this code for a
 * panic and a safety lock alike, and never name a thread in it.
 */
function isClosedRefusal(res: Response, payload: { code?: string } | null): boolean {
  return res.status === 423 && payload?.code === 'CONVERSATION_CLOSED'
}

export function Workspace({
  user,
  initialConversations,
  locked = false,
}: {
  user: WorkspaceUser
  initialConversations: ConversationSummary[]
  /** The member's counseling is closed; the server sent no threads. */
  locked?: boolean
}) {
  const router = useRouter()
  const [conversations, setConversations] = useState(initialConversations)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [loadingThread, setLoadingThread] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [model, setModel] = useState(modelOptions('')[0].model)
  const [searchOpen, setSearchOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState<string>('NORMAL')
  const [menuFor, setMenuFor] = useState<string | null>(null)
  // The safety lock. On this surface the app IS the chat, so locking the
  // conversation locks everything the user can reach.
  //
  // '' rather than null when opening locked: CrisisLock shows for any non-null
  // reason and prints no reason line for '', which is also what the chat
  // route's refusal sends, so a panic and a lock look the same here.
  const [crisisReason, setCrisisReason] = useState<string | null>(locked ? '' : null)
  // True while the server is withholding the thread list. The sidebar then
  // says conversations are paused -- never "nothing here", which would be
  // false -- and names none of them.
  const [paused, setPaused] = useState(locked)

  const bottomRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  // Grow the composer with its content, up to a ceiling.
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [input])

  /* ------------------------------------------------------------- Threads */

  // Drops everything conversational from state and raises the crisis screen.
  // Called when a read comes back closed mid-session, e.g. a panic on another
  // tab: what this tab already holds must not stay behind the overlay.
  const enterClosed = useCallback(() => {
    setActiveId(null)
    setMessages([])
    setConversations([])
    setPaused(true)
    setCrisisReason('')
  }, [])

  const openThread = useCallback(async (id: string) => {
    setActiveId(id)
    setLoadingThread(true)
    setError(null)
    try {
      const res = await fetch(`/api/chatrestore/conversations/${id}`)
      const data = await res.json().catch(() => null)
      if (isClosedRefusal(res, data)) {
        enterClosed()
        return
      }
      if (!res.ok || !data) throw new Error('load failed')
      setModel(data.conversation.model)
      setMode(data.conversation.mode)
      setMessages(
        (data.conversation.messages ?? []).map((m: ChatMessage & { structured?: unknown }) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          structured: (m.structured as StructuredResponse | null) ?? null,
        }))
      )
    } catch {
      setError('That conversation could not be opened.')
    } finally {
      setLoadingThread(false)
    }
  }, [enterClosed])

  const newThread = useCallback(() => {
    setActiveId(null)
    setMessages([])
    setError(null)
    setInput('')
  }, [])

  const renameThread = useCallback(async (id: string, current: string) => {
    const title = window.prompt('Rename this conversation', current)
    if (!title || title.trim() === current) return
    const res = await fetch(`/api/chatrestore/conversations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: title.trim() }),
    })
    setMenuFor(null)
    if (isClosedRefusal(res, await res.clone().json().catch(() => null))) {
      enterClosed()
      return
    }
    if (res.ok) {
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title: title.trim() } : c))
      )
    }
  }, [enterClosed])

  const deleteThread = useCallback(
    async (id: string) => {
      if (!window.confirm('Delete this conversation? This cannot be undone.')) return
      const res = await fetch(`/api/chatrestore/conversations/${id}`, { method: 'DELETE' })
      if (isClosedRefusal(res, await res.clone().json().catch(() => null))) {
        setMenuFor(null)
        enterClosed()
        return
      }
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== id))
        if (activeId === id) newThread()
      }
      setMenuFor(null)
    },
    [activeId, newThread, enterClosed]
  )

  /* ---------------------------------------------------------------- Send */

  const send = async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || sending) return

    setError(null)
    setSending(true)
    setInput('')

    const outgoing: ChatMessage = { id: `local-${Date.now()}`, role: 'user', content: trimmed }
    const history = [...messages, outgoing]
    setMessages(history)

    try {
      // A thread is created on the first message so the sidebar can show it.
      let threadId = activeId
      if (!threadId) {
        const created = await fetch('/api/chatrestore/conversations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, mode }),
        })
        const createdPayload = await created.json().catch(() => null)
        if (isClosedRefusal(created, createdPayload)) {
          // Closed since the page loaded. Keep the draft so the member does
          // not have to retype it once the code reopens things.
          enterClosed()
          setInput(trimmed)
          return
        }
        if (!created.ok || !createdPayload) throw new Error('thread')
        const { conversation } = createdPayload
        threadId = conversation.id
        setActiveId(threadId)
        setConversations((prev) => [conversation, ...prev])
      }

      const res = await fetch('/api/chatrestore/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history.map((m) => ({ role: m.role, content: m.content })),
          conversationId: threadId,
          mode,
        }),
      })
      // The route refuses a caller it cannot serve with a machine-readable
      // code. Throwing on all of them alike sent a member with no disclosure
      // on file, and a member whose session had expired, to the same dead
      // sentence -- when each has somewhere useful to be.
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          code?: string
          error?: string
        }
        const destination = gateRedirect(payload)
        if (destination) {
          router.push(destination)
          return
        }
        // Rate limits, length refusals and care redirects carry wording
        // written for the person reading it. Show that, not our generic line.
        if (payload?.error) throw new ChatGateError(payload.error)
        throw new Error(`chat: ${res.status}`)
      }
      if (!res.body) throw new Error('chat: empty body')

      // streamObject sends partial JSON; the complete object is the accumulated text.
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let raw = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        raw += decoder.decode(value, { stream: true })
      }

      const structured: StructuredResponse = JSON.parse(raw)
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: structured.acknowledgement ?? 'I am here with you.',
          structured,
        },
      ])

      // Raised after the turn is stored, so the conversation is intact
      // underneath once the code reopens it.
      if (shouldLockForCrisis(structured)) {
        setCrisisReason(structured?.human_escalation?.reason ?? null)
      }

      // Reflect the auto-generated title the server derived.
      setConversations((prev) =>
        prev.map((c) =>
          c.id === threadId && c.title === 'New chat'
            ? { ...c, title: trimmed.length > 60 ? `${trimmed.slice(0, 57)}…` : trimmed }
            : c
        )
      )
    } catch (err) {
      // The server's own wording where there is one, because it is written for
      // the member: how long to wait, that the message was too long, or the
      // care redirect. Anything else -- a dropped connection, a body that would
      // not parse -- carries a developer's wording, so it stays in the console
      // and the member gets the generic line.
      if (!(err instanceof ChatGateError)) console.error(err)
      setError(
        err instanceof ChatGateError
          ? err.message
          : 'That message did not go through. Please try again.'
      )
      setMessages((prev) => prev.filter((m) => m.id !== outgoing.id))
      setInput(trimmed)
    } finally {
      setSending(false)
    }
  }

  const initials = `${user.firstName?.[0] ?? ''}${user.lastName?.[0] ?? ''}`.toUpperCase() || 'M'

  /* ================================================================ Render */

  return (
    <>
      {/*
        On this surface the app is only the chat, so a locked conversation is a
        locked app: the overlay covers the sidebar and thread list too, and the
        verification code is the only way through.
      */}
      {crisisReason !== null && (
        <CrisisLock reason={crisisReason} />
      )}
    <div className="flex h-full">
      {/* ------------------------------------------------------- Sidebar */}
      <aside
        className={`${
          sidebarOpen ? 'w-64' : 'w-0'
        } shrink-0 overflow-hidden bg-[#171717] transition-[width] duration-200`}
      >
        <div className="flex h-full w-64 flex-col">
          <div className="flex items-center gap-1 p-2.5">
            <button
              onClick={() => setSidebarOpen(false)}
              aria-label="Close sidebar"
              className="rounded-lg p-2 text-[#b4b4b4] hover:bg-[#2f2f2f]"
            >
              <PanelLeftClose className="h-5 w-5" />
            </button>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight text-white">
              Chat<span className="text-mv-rose">Restore</span>
            </span>
            <button
              onClick={newThread}
              aria-label="New chat"
              className="rounded-lg p-2 text-[#b4b4b4] hover:bg-[#2f2f2f]"
            >
              <MessageSquarePlus className="h-5 w-5" />
            </button>
          </div>

          <button
            onClick={newThread}
            className="mx-2.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-sm font-medium hover:bg-[#2f2f2f]"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[#171717]">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            New chat
          </button>

          {/* Search is real -- it narrows the chat list below. Everything
              under it is in COMING_SOON_NAV and admits as much. */}
          <button
            onClick={() => {
              setSearchOpen((open) => !open)
              setSearch('')
            }}
            aria-expanded={searchOpen}
            className="mx-2.5 mt-0.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[#ececec] hover:bg-[#2f2f2f]"
          >
            <span className="flex h-6 w-6 items-center justify-center">
              <Search className="h-4 w-4" />
            </span>
            Search
          </button>

          {searchOpen && (
            <div className="mx-2.5 mt-1">
              <label className="sr-only" htmlFor="chat-search">
                Search your chats
              </label>
              <input
                id="chat-search"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search your chats"
                className="w-full rounded-lg bg-[#2f2f2f] px-2.5 py-2 text-sm text-white placeholder:text-[#8f8f8f] focus:outline-none focus:ring-1 focus:ring-mv-rose"
              />
            </div>
          )}

          <ul className="mt-0.5 space-y-0.5 px-2.5">
            {WORKSPACE_NAV.map((item) => {
              const Icon = NAV_ICONS[item.icon]
              return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-[#ececec] hover:bg-[#2f2f2f]"
                >
                  <span className="flex h-6 w-6 items-center justify-center">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {/* The page is real; the pill now means the model behind it
                      is not answering yet, which the page itself explains. */}
                  {item.status === 'preview' && (
                    <span className="shrink-0 rounded-full border border-white/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-[#8f8f8f]">
                      Soon
                    </span>
                  )}
                </Link>
              </li>
              )
            })}
          </ul>

          <nav className="mt-4 flex-1 overflow-y-auto px-2.5">
            <p className="px-2.5 pb-2 text-xs font-medium text-[#8f8f8f]">Chats</p>
            {paused ? (
              <p className="px-2.5 py-3 text-xs text-[#8f8f8f]">
                Your conversations are paused. Enter a verification code to see them.
              </p>
            ) : (
              matching(conversations, search).length === 0 && (
                <p className="px-2.5 py-3 text-xs text-[#8f8f8f]">
                  {search.trim() ? 'No chats match that.' : 'Nothing here yet.'}
                </p>
              )
            )}
            <ul className="space-y-0.5">
              {matching(conversations, search).map((conversation) => (
                <li key={conversation.id} className="group relative">
                  <button
                    onClick={() => openThread(conversation.id)}
                    className={`flex w-full items-center rounded-lg px-2.5 py-2 text-left text-sm ${
                      activeId === conversation.id
                        ? 'bg-[#2f2f2f] text-white'
                        : 'text-[#ececec] hover:bg-[#2f2f2f]'
                    }`}
                  >
                    <span className="truncate pr-6">{conversation.title}</span>
                  </button>

                  <button
                    onClick={() => setMenuFor(menuFor === conversation.id ? null : conversation.id)}
                    aria-label="Conversation options"
                    className="absolute right-1 top-1.5 rounded p-1.5 text-[#b4b4b4] opacity-0 hover:bg-[#404040] focus:opacity-100 group-hover:opacity-100"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>

                  {menuFor === conversation.id && (
                    <div className="absolute right-1 top-9 z-20 w-40 overflow-hidden rounded-lg border border-white/10 bg-[#2f2f2f] py-1 shadow-xl">
                      <button
                        onClick={() => renameThread(conversation.id, conversation.title)}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-sm hover:bg-[#404040]"
                      >
                        <Pencil className="h-4 w-4" /> Rename
                      </button>
                      <button
                        onClick={() => deleteThread(conversation.id)}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-red-400 hover:bg-[#404040]"
                      >
                        <Trash2 className="h-4 w-4" /> Delete
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </nav>

          {/* Account */}
          <div className="border-t border-white/10 p-2.5">
            <div className="flex items-center gap-2.5 rounded-lg px-2.5 py-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mv-rose text-xs font-semibold text-plum-950">
                {initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">
                  {user.firstName} {user.lastName}
                </span>
                <span className="block text-xs capitalize text-[#8f8f8f]">
                  {user.tier.toLowerCase()} plan
                </span>
              </span>
            </div>
            {/* ChatRestore reports to the admin back office, and the back
                office is on the main site: /admin is in MAIN_ONLY_PREFIXES, so
                this host forwards it rather than serving it. An absolute href
                goes straight there instead of relying on that forward, and the
                link is shown only to the roles the admin pages admit, so
                nobody is offered a door that answers 403. */}
            {REPORTING_ROLES.includes(user.role) && (
              <a
                href={mainSiteHref('/admin/chatrestore-cases')}
                className="mt-1 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[#b4b4b4] hover:bg-[#2f2f2f]"
              >
                <Shield className="h-4 w-4" /> Admin back office
              </a>
            )}

            {/* NextAuth's sign-out endpoint is an API route, not a page, so it
                needs a real navigation -- <Link> would client-route and never
                hit it. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/api/auth/signout"
              className="mt-1 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[#b4b4b4] hover:bg-[#2f2f2f]"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </a>
          </div>
        </div>
      </aside>

      {/* ---------------------------------------------------------- Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="flex h-14 shrink-0 items-center gap-2 px-3">
          {!sidebarOpen && (
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
              className="rounded-lg p-2 text-[#b4b4b4] hover:bg-[#2f2f2f]"
            >
              <PanelLeftOpen className="h-5 w-5" />
            </button>
          )}

          {/* Model picker */}
          <label className="relative inline-flex items-center">
            <span className="sr-only">Model</span>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="appearance-none rounded-lg bg-transparent py-1.5 pl-2.5 pr-8 text-sm font-medium text-[#ececec] hover:bg-[#2f2f2f] focus:outline-none"
            >
              {modelOptions(model).map((option) => (
                <option key={option.model} value={option.model} className="bg-[#2f2f2f]">
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 h-4 w-4 text-[#8f8f8f]" />
          </label>

          {/* Mode picker */}
          <label className="relative inline-flex items-center">
            <span className="sr-only">Guidance mode</span>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="appearance-none rounded-lg bg-transparent py-1.5 pl-2.5 pr-8 text-sm text-[#b4b4b4] hover:bg-[#2f2f2f] focus:outline-none"
            >
              {MODES.map((option) => (
                <option key={option.id} value={option.id} className="bg-[#2f2f2f]">
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 h-4 w-4 text-[#8f8f8f]" />
          </label>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 pb-6">
            {loadingThread ? (
              <div className="flex h-full items-center justify-center py-24">
                <Loader2 className="h-6 w-6 animate-spin text-[#8f8f8f]" />
              </div>
            ) : messages.length === 0 ? (
              <EmptyState firstName={user.firstName} onPick={send} />
            ) : (
              <div className="space-y-7 py-6">
                {messages.map((message) =>
                  message.role === 'user' ? (
                    <div key={message.id} className="flex justify-end">
                      <div className="max-w-[75%] whitespace-pre-wrap rounded-3xl bg-[#303030] px-5 py-2.5 text-[15px] leading-relaxed">
                        {message.content}
                      </div>
                    </div>
                  ) : (
                    <AssistantTurn key={message.id} message={message} />
                  )
                )}

                {sending && (
                  <div className="flex items-center gap-2.5 text-sm text-[#8f8f8f]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Thinking through your situation…
                  </div>
                )}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="shrink-0 px-4 pb-4">
          <div className="mx-auto w-full max-w-3xl">
            {error && (
              <div className="mb-2 flex items-center gap-2 rounded-lg bg-red-500/10 px-3.5 py-2 text-sm text-red-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
                <button onClick={() => setError(null)} className="ml-auto" aria-label="Dismiss">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault()
                send(input)
              }}
              className="flex items-end gap-2 rounded-3xl bg-[#303030] p-2.5"
            >
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send(input)
                  }
                }}
                rows={1}
                maxLength={4000}
                placeholder="Tell ChatRestore what is happening…"
                aria-label="Message"
                className="max-h-[200px] flex-1 resize-none bg-transparent px-3 py-2 text-[15px] leading-relaxed placeholder:text-[#8f8f8f] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label="Send"
                className="mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#171717] transition-opacity disabled:opacity-30"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-5 w-5" />
                )}
              </button>
            </form>

            <p className="mt-2.5 text-center text-xs text-[#8f8f8f]">
              ChatRestore offers pastoral guidance, not legal, medical or clinical advice. In immediate
              danger, contact your local emergency number.
            </p>
          </div>
        </div>
      </div>
    </div>
    </>
  )
}

/* ===========================================================================
   Pieces
   =========================================================================== */

function EmptyState({
  firstName,
  onPick,
}: {
  firstName: string
  onPick: (text: string) => void
}) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center">
      <h1 className="font-serif text-3xl font-semibold">
        Where would you like to start{firstName ? `, ${firstName}` : ''}?
      </h1>
      <div className="mt-10 grid w-full max-w-2xl gap-3 sm:grid-cols-2">
        {STARTERS.map((starter) => (
          <button
            key={starter.text}
            onClick={() => onPick(starter.text)}
            className="flex items-start gap-3 rounded-2xl border border-white/10 p-4 text-left text-sm text-[#b4b4b4] transition-colors hover:bg-[#2f2f2f]"
          >
            <starter.icon className="mt-0.5 h-4 w-4 shrink-0 text-mv-rose" />
            {starter.text}
          </button>
        ))}
      </div>
    </div>
  )
}

/** An assistant turn: the acknowledgement, then the structured guidance. */
function AssistantTurn({ message }: { message: ChatMessage }) {
  const s = message.structured

  if (!s) {
    return <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{message.content}</p>
  }

  if (s.upgrade_required) {
    return (
      <div className="rounded-2xl border border-mv-rose/30 bg-mv-rose/10 p-6">
        <h3 className="font-semibold text-white">You have reached the free plan limit</h3>
        <p className="mt-2 text-sm leading-relaxed text-[#b4b4b4]">
          Upgrade to keep going. Crisis support stays available on every plan, including free.
        </p>
        <a
          href="/pricing"
          className="mt-5 inline-block rounded-xl bg-mv-rose px-5 py-2.5 text-sm font-semibold text-plum-950"
        >
          See plans
        </a>
      </div>
    )
  }

  return (
    <div className="space-y-5 text-[15px] leading-relaxed">
      {s.acknowledgement && <p>{s.acknowledgement}</p>}

      {s.risk_level && (
        <span
          className={`inline-block rounded-full px-3 py-1 text-xs font-semibold capitalize ${
            RISK_STYLE[s.risk_level] ?? 'bg-white/10 text-[#b4b4b4]'
          }`}
        >
          Risk: {s.risk_level}
        </span>
      )}

      {s.situation_summary && <p className="text-[#b4b4b4]">{s.situation_summary}</p>}

      {s.immediate_grounding_action && (
        <Block title="Right now">
          <p>{s.immediate_grounding_action}</p>
        </Block>
      )}

      {!!s.next_steps?.length && (
        <Block title="Next steps">
          <ol className="space-y-2">
            {s.next_steps.map((step, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs">
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </Block>
      )}

      {!!s.avoid_actions?.length && (
        <Block title="What to avoid">
          <ul className="space-y-2">
            {s.avoid_actions.map((item, i) => (
              <li key={i} className="flex gap-2.5">
                <X className="mt-1 h-3.5 w-3.5 shrink-0 text-red-400" />
                {item}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {(s.biblical_principle || !!s.scripture_references?.length) && (
        <Block title="Scripture">
          {s.biblical_principle && <p className="font-medium">{s.biblical_principle}</p>}
          {!!s.scripture_references?.length && (
            <div className="mt-2 flex flex-wrap gap-2">
              {s.scripture_references.map((ref) => (
                <span
                  key={ref}
                  className="rounded-full bg-mv-rose/15 px-2.5 py-1 text-xs font-medium text-mv-rose"
                >
                  {ref}
                </span>
              ))}
            </div>
          )}
          {s.scripture_explanation && (
            <p className="mt-3 text-[#b4b4b4]">{s.scripture_explanation}</p>
          )}
        </Block>
      )}

      {s.practical_assignment && (
        <Block title="This week">
          <p>{s.practical_assignment}</p>
        </Block>
      )}

      {s.personalised_prayer && (
        <Block title="A prayer for you">
          <p className="italic text-[#b4b4b4]">{s.personalised_prayer}</p>
        </Block>
      )}

      {!!s.confirmed_facts?.length && (
        <Block title="What I have understood">
          <ul className="space-y-1.5">
            {s.confirmed_facts.map((fact, i) => (
              <li key={i} className="flex gap-2.5 text-[#b4b4b4]">
                <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                {fact}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {s.human_escalation?.required && (
        <div className="flex gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-5">
          <LifeBuoy className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
          <div>
            <p className="font-semibold text-amber-100">This should reach a person</p>
            {s.human_escalation.reason && (
              <p className="mt-1.5 text-sm text-amber-100/75">{s.human_escalation.reason}</p>
            )}
          </div>
        </div>
      )}

      {!!s.follow_up_questions?.length && (
        <div className="border-t border-white/10 pt-4">
          <p className="text-xs font-medium text-[#8f8f8f]">You could tell me</p>
          <ul className="mt-2 space-y-1.5">
            {s.follow_up_questions.map((question, i) => (
              <li key={i} className="text-sm text-[#b4b4b4]">
                {question}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#8f8f8f]">
        {title}
      </h3>
      {children}
    </section>
  )
}
