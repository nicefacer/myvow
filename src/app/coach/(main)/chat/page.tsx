'use client'

import { Send, User, Bot, AlertTriangle, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { useRef, useEffect, useState, Suspense } from 'react'
import type { FormEvent } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

/** One turn in the local conversation. `structured` is the full object the
 * guarded route returns for an assistant turn; user turns never have one. */
interface ChatPageMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  structured?: any
}

let messageIdSeq = 0
/** Monotonic id for locally-created messages -- no server round trip needed
 * to key a list item. */
function nextMessageId(): string {
  messageIdSeq += 1
  return `local-${messageIdSeq}`
}

function CovenantAssessmentCard({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="mt-4 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4 text-sm text-slate-800">
      <h4 className="font-serif font-bold text-slate-900 border-b border-slate-200 pb-2">ChatRestore Assessment</h4>

      {data.risk_level && (
        <div><strong className="text-slate-600 uppercase text-xs">Risk Level:</strong> <span className={`font-semibold ${data.risk_level === 'urgent' ? 'text-red-600' : 'text-slate-900'}`}>{data.risk_level}</span></div>
      )}

      {data.next_steps && data.next_steps.length > 0 && (
        <div>
          <strong className="text-slate-600 uppercase text-xs">Next Steps:</strong>
          <ul className="list-disc pl-5 mt-1 space-y-1">
            {data.next_steps.map((step: string, i: number) => <li key={i}>{step}</li>)}
          </ul>
        </div>
      )}

      {data.biblical_principle && (
        <div className="bg-blue-50 border border-blue-100 p-3 rounded-lg">
          <strong className="text-blue-800 uppercase text-xs block mb-1">Biblical Principle</strong>
          {/*
            Rendered without quotation marks, deliberately. This field is the
            model's own paraphrase, and the design does not wording-check
            unquoted paraphrase. Wrapping it in quotes here turned it into a
            displayed quotation attributed to the references printed below it,
            which is the one thing the guardrail exists to prevent.
          */}
          <p className="text-blue-900 italic">{data.biblical_principle}</p>
          {data.scripture_references && data.scripture_references.length > 0 && <p className="text-xs text-blue-700 mt-2 font-semibold">— {data.scripture_references.join(', ')}</p>}
        </div>
      )}

      {data.personalised_prayer && (
        <div className="bg-rose-50 border border-rose-100 p-3 rounded-lg">
          <strong className="text-rose-800 uppercase text-xs block mb-1">A Prayer For You</strong>
          <p className="text-rose-900">{data.personalised_prayer}</p>
        </div>
      )}
    </div>
  )
}


function CoachChatContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const mode = searchParams.get('mode')
  const trigger = searchParams.get('trigger')
  const isCrisis = mode === 'crisis'

  const [messages, setMessages] = useState<ChatPageMessage[]>([
    {
      id: '1',
      role: 'assistant',
      content: isCrisis
        ? `I can see you're facing a difficult moment with: ${trigger?.replace('_', ' ').toLowerCase()}. I am here for you right now. Take a deep breath. How can I help you navigate this?`
        : "Hello. I am ChatRestore, your Matrimony+ Marriage Coach. I'm here to support you with biblical principles and practical guidance. How can I help you and your marriage today?"
    }
  ])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  /** Sends the whole running transcript to the guarded route and appends its
   * reply. Mirrors src/components/chatrestore/ChatInterface.tsx: same
   * fetch/json shape, same 401/403 code handling, so a mid-conversation
   * sign-out or missing consent sends the user somewhere useful instead of
   * showing them a raw error. */
  async function sendMessage(text: string) {
    if (!text.trim() || isLoading) return

    const outgoing: ChatPageMessage[] = [...messages, { id: nextMessageId(), role: 'user', content: text }]
    setMessages(outgoing)
    setInput('')
    setIsLoading(true)

    try {
      const res = await fetch('/api/chatrestore/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: outgoing.map((m) => ({ role: m.role, content: m.content })),
        }),
      })

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}))
        if (payload?.code === 'CONSENT_REQUIRED') {
          router.push('/chatrestore/consent')
          return
        }
        if (payload?.code === 'AUTH_REQUIRED') {
          router.push('/auth/c/login?callbackUrl=/coach/chat')
          return
        }
        throw new Error(payload?.error || 'API Error')
      }

      const structured = await res.json()
      setMessages((prev) => [
        ...prev,
        {
          id: nextMessageId(),
          role: 'assistant',
          content: structured?.acknowledgement || 'I am here for you.',
          structured,
        },
      ])
    } catch (error) {
      console.error(error)
      setMessages((prev) => [
        ...prev,
        { id: nextMessageId(), role: 'assistant', content: 'Connection error. Please try again.' },
      ])
    } finally {
      setIsLoading(false)
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    void sendMessage(input)
  }

  return (
    <div className="flex flex-col h-[calc(100dvh-4rem)] max-w-4xl mx-auto p-4 md:p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-4">
          <Link href="/coach" aria-label="Back to coach home" className="p-2 hover:bg-slate-100 rounded-lg text-slate-500 transition-colors">
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </Link>
          <div>
            <h1 className="text-xl font-serif font-bold flex items-center gap-2">
              <span className={isCrisis ? "text-red-700" : "text-slate-900"}>ChatRestore</span>
              <span className={isCrisis ? "bg-red-100 text-red-700 text-xs px-2 py-0.5 rounded-full uppercase tracking-wider font-sans" : "bg-blue-100 text-blue-700 text-xs px-2 py-0.5 rounded-full uppercase tracking-wider font-sans"}>
                {isCrisis ? "CRISIS MODE" : "AI Coach"}
              </span>
            </h1>
            <p className={isCrisis ? "text-sm text-red-500 font-bold" : "text-sm text-slate-500 font-medium"}>
              {isCrisis ? "Prioritizing your immediate emotional safety" : "Safe, private, and biblically grounded"}
            </p>
          </div>
        </div>

        <button className="flex items-center gap-2 text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 px-3 py-2 rounded-lg transition-colors">
          <AlertTriangle className="w-4 h-4" />
          Crisis SOS
        </button>
      </div>

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto mb-6 pr-2 space-y-6 scrollbar-thin scrollbar-thumb-slate-200" role="log" aria-label="Conversation">
        {messages.map((m) => (
          <div key={m.id} className={`flex gap-4 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {m.role === 'assistant' && (
              <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center shrink-0 mt-1">
                <Bot className="w-5 h-5" />
              </div>
            )}

            <div className={`max-w-[80%] rounded-2xl px-5 py-3.5 shadow-sm ${
              m.role === 'user'
                ? 'bg-blue-600 text-white rounded-tr-sm'
                : 'bg-white border border-slate-100 text-slate-700 rounded-tl-sm'
            }`}>
              {m.role === 'assistant' ? (
                <>
                  <p className="whitespace-pre-wrap leading-relaxed text-[15px]">{m.content}</p>
                  <CovenantAssessmentCard data={m.structured} />
                </>
              ) : (
                <p className="whitespace-pre-wrap leading-relaxed text-[15px]">{m.content}</p>
              )}
            </div>

            {m.role === 'user' && (
              <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 mt-1">
                <User className="w-5 h-5" />
              </div>
            )}
          </div>
        ))}
        {isLoading && (
          <div className="flex gap-4 justify-start">
            <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div className="bg-white border border-slate-100 rounded-2xl rounded-tl-sm px-5 py-4 shadow-sm flex gap-1 items-center">
              <div className="w-2 h-2 bg-blue-400 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
              <div className="w-2 h-2 bg-blue-400 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
              <div className="w-2 h-2 bg-blue-400 rounded-full animate-bounce"></div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Form */}
      <form onSubmit={handleSubmit} className="relative mt-auto">
        <input aria-label="Message"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Share what's on your mind..."
          className="w-full bg-white border border-slate-200 rounded-2xl pl-6 pr-14 py-4 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-slate-700 placeholder:text-slate-400"
          disabled={isLoading}
        />
        <Button
          type="submit"
          disabled={isLoading || !input?.trim()}
          size="icon"
          className="absolute right-2 top-2 h-10 w-10 rounded-xl bg-blue-600 hover:bg-blue-700 shadow-sm"
        >
          <Send className="w-4 h-4" />
        </Button>
      </form>
      <p className="text-center text-xs text-slate-500 mt-4">
        ChatRestore can make mistakes. Consider verifying important information. If you are in physical danger, please call emergency services.
      </p>
    </div>
  )
}

export default function CoachChat() {
  return (
    <Suspense fallback={<div>Loading chat...</div>}>
      <CoachChatContent />
    </Suspense>
  )
}
