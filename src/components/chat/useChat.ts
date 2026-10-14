'use client'

/**
 * Slice 15b: chat transport for a conversation. The poll and send calls live
 * ONLY in this file (fetchMessages / postMessage) so a websocket transport can
 * replace them later without touching ChatPanel.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

export type ChatMessageKind = 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE'

export type ChatMessage = {
  id: string
  senderId: string
  senderName: string
  kind: ChatMessageKind
  body: string
  attachmentMediaId: string | null
  createdAt: string
}

export type OutgoingMessage = { kind: ChatMessageKind; body?: string; attachmentMediaId?: string }

export const POLL_INTERVAL_MS = 4000

// --- Transport (swap these two for a websocket later) -----------------------

async function fetchMessages(conversationId: string, since: string | null): Promise<ChatMessage[]> {
  const qs = since ? `?since=${encodeURIComponent(since)}` : ''
  const res = await fetch(`/api/conversations/${conversationId}/messages${qs}`)
  if (!res.ok) throw new Error('Could not load messages.')
  const data = await res.json()
  return (data.messages ?? []) as ChatMessage[]
}

async function postMessage(conversationId: string, message: OutgoingMessage): Promise<ChatMessage> {
  const res = await fetch(`/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Could not send that message.')
  return data.message as ChatMessage
}

// --- Hook -------------------------------------------------------------------

function mergeMessages(prev: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return prev
  const seen = new Set(prev.map((m) => m.id))
  const fresh = incoming.filter((m) => !seen.has(m.id))
  if (fresh.length === 0) return prev
  // Keep server order (createdAt, then id) even when a sent message and a poll interleave.
  return [...prev, ...fresh].sort((a, b) =>
    a.createdAt === b.createdAt ? (a.id < b.id ? -1 : 1) : a.createdAt < b.createdAt ? -1 : 1
  )
}

export function useChat(conversationId: string, pollMs: number = POLL_INTERVAL_MS) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const lastIdRef = useRef<string | null>(null)
  // The conversation this hook currently shows; guards late send() results.
  const activeIdRef = useRef(conversationId)

  useEffect(() => {
    // Per-effect token: every effect run (i.e. every conversationId/pollMs
    // change) gets its own `cancelled` flag and its own in-flight flag, so a
    // late response from a previous conversation can never touch this state.
    let cancelled = false
    let inFlight = false
    activeIdRef.current = conversationId
    lastIdRef.current = null
    setMessages([])
    setLoading(true)
    setError('')

    async function poll() {
      if (cancelled || inFlight) return
      inFlight = true
      try {
        const incoming = await fetchMessages(conversationId, lastIdRef.current)
        if (cancelled) return
        if (incoming.length > 0) lastIdRef.current = incoming[incoming.length - 1].id
        setMessages((prev) => mergeMessages(prev, incoming))
        setError('')
      } catch (e) {
        if (cancelled) return
        setError(e instanceof Error ? e.message : 'Could not load messages.')
      } finally {
        inFlight = false
        if (!cancelled) setLoading(false)
      }
    }

    void poll()
    const timer = setInterval(() => void poll(), pollMs)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [conversationId, pollMs])

  const send = useCallback(
    async (message: OutgoingMessage): Promise<boolean> => {
      setSending(true)
      setError('')
      try {
        const sent = await postMessage(conversationId, message)
        // The user may have switched conversations while this was in flight.
        if (activeIdRef.current !== conversationId) return true
        // Merge by id; the next poll cursor still comes from the poll itself,
        // so messages from others sent before ours are never skipped.
        setMessages((prev) => mergeMessages(prev, [sent]))
        return true
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not send that message.')
        return false
      } finally {
        setSending(false)
      }
    },
    [conversationId]
  )

  return { messages, loading, error, sending, send }
}
