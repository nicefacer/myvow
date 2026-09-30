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
  const inFlightRef = useRef(false)

  const poll = useCallback(async () => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    try {
      const incoming = await fetchMessages(conversationId, lastIdRef.current)
      if (incoming.length > 0) lastIdRef.current = incoming[incoming.length - 1].id
      setMessages((prev) => mergeMessages(prev, incoming))
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load messages.')
    } finally {
      inFlightRef.current = false
      setLoading(false)
    }
  }, [conversationId])

  useEffect(() => {
    let cancelled = false
    setMessages([])
    setLoading(true)
    lastIdRef.current = null
    inFlightRef.current = false
    void poll()
    const timer = setInterval(() => {
      if (!cancelled) void poll()
    }, pollMs)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [poll, pollMs])

  const send = useCallback(
    async (message: OutgoingMessage): Promise<boolean> => {
      setSending(true)
      setError('')
      try {
        const sent = await postMessage(conversationId, message)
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
