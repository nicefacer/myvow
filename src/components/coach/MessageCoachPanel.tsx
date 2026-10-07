'use client'

/**
 * "Message this coach": opens (get-or-create) the existing 1:1 conversation via
 * /api/conversations/direct, then shows the shared ChatPanel inline. Nothing new
 * is stored here.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useState } from 'react'
import { Loader2, MessageSquare } from 'lucide-react'
import { ChatPanel } from '@/components/chat/ChatPanel'

export function MessageCoachPanel({
  coachUserId,
  coachName,
  currentUserId,
}: {
  coachUserId: string
  coachName: string
  currentUserId: string
}) {
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function open() {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/conversations/direct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: coachUserId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.conversationId) {
        throw new Error(data?.error || 'Could not open that conversation.')
      }
      setConversationId(data.conversationId as string)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open that conversation.')
    } finally {
      setBusy(false)
    }
  }

  if (conversationId) {
    return <ChatPanel conversationId={conversationId} currentUserId={currentUserId} />
  }

  return (
    <div>
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className="inline-flex items-center gap-2 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquare className="h-4 w-4" />}
        Message {coachName}
      </button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  )
}
