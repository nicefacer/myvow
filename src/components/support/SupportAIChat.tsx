'use client'

import { useState, useRef, useEffect } from 'react'
import { Sparkles, Send, Loader2, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

type ChatTurn = { role: 'user' | 'assistant'; content: string }

/**
 * The instant AI support agent (Slice 6 item 1) -- available to every plan,
 * answers from MyVow's own help knowledge (src/lib/ai/agents.ts
 * supportAgent()), and opens a ticket automatically when it cannot resolve
 * something. Distinct from live chat (support.livechat, paid-gated) below.
 */
export function SupportAIChat({ onTicketOpened }: { onTicketOpened?: (ticketId: string) => void }) {
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [ticketOpened, setTicketOpened] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [turns])

  async function send() {
    const message = input.trim()
    if (!message || sending) return
    setInput('')
    const history = turns
    setTurns((t) => [...t, { role: 'user', content: message }])
    setSending(true)
    try {
      const res = await fetch('/api/support/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setTurns((t) => [...t, { role: 'assistant', content: data.error ?? 'Something went wrong.' }])
        return
      }
      setTurns((t) => [...t, { role: 'assistant', content: data.reply }])
      if (data.shouldEscalate && data.ticketId) {
        setTicketOpened(data.ticketId)
        onTicketOpened?.(data.ticketId)
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <Card>
      <CardContent className="p-5 space-y-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <Sparkles className="w-4 h-4 text-rose-500" /> Ask the instant support agent
        </p>

        {turns.length > 0 && (
          <div className="max-h-72 overflow-y-auto space-y-2 rounded-xl bg-slate-50 p-3" role="log" aria-label="Support conversation">
            {turns.map((t, i) => (
              <div
                key={i}
                className={`rounded-lg px-3 py-2 text-sm max-w-[85%] ${
                  t.role === 'user' ? 'ml-auto bg-plum-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
                }`}
              >
                {t.content}
              </div>
            ))}
            {ticketOpened && (
              <p className="flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                <CheckCircle2 className="w-3.5 h-3.5" />
                A support ticket was opened for a human to follow up.
              </p>
            )}
            <div ref={bottomRef} />
          </div>
        )}

        <div className="flex gap-2">
          <input aria-label="Ask the support assistant"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            placeholder="Ask about your plan, billing, ChatRestore limits…"
            className="flex-1 text-sm rounded-lg border border-slate-200 px-3 py-2"
          />
          <Button size="sm" onClick={send} disabled={sending || !input.trim()}>
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
