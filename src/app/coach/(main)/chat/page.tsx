'use client'

import { useChat } from '@ai-sdk/react'
import type { UIMessage } from 'ai'
import { Send, User, Bot, AlertTriangle, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { useRef, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import { parseCovenantMessage } from '@/lib/covenant-parser'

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
          <p className="text-blue-900 italic">"{data.biblical_principle}"</p>
          {data.scripture_references && <p className="text-xs text-blue-700 mt-2 font-semibold">— {data.scripture_references.join(', ')}</p>}
        </div>
      )}
      
      {data.prayer && (
        <div className="bg-rose-50 border border-rose-100 p-3 rounded-lg">
          <strong className="text-rose-800 uppercase text-xs block mb-1">A Prayer For You</strong>
          <p className="text-rose-900">{data.prayer}</p>
        </div>
      )}
    </div>
  )
}


function CoachChatContent() {
  const searchParams = useSearchParams()
  const mode = searchParams.get('mode')
  const trigger = searchParams.get('trigger')
  const isCrisis = mode === 'crisis'

  const { messages, input, handleInputChange, handleSubmit, isLoading } = useChat({
    api: `/api/chat?mode=${mode || ''}&trigger=${trigger || ''}`,
    initialMessages: [
      {
        id: '1',
        role: 'assistant',
        content: isCrisis 
          ? `I can see you're facing a difficult moment with: ${trigger?.replace('_', ' ').toLowerCase()}. I am here for you right now. Take a deep breath. How can I help you navigate this?`
          : "Hello. I am ChatRestore, your Matrimony+ Marriage Coach. I'm here to support you with biblical principles and practical guidance. How can I help you and your marriage today?"
      }
    ]
  } as any) as any
  
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] max-w-4xl mx-auto p-4 md:p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-4">
          <Link href="/coach" className="p-2 hover:bg-slate-100 rounded-lg text-slate-500 transition-colors">
            <ArrowLeft className="w-5 h-5" />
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
      <div className="flex-1 overflow-y-auto mb-6 pr-2 space-y-6 scrollbar-thin scrollbar-thumb-slate-200">
        {messages.map((m: any) => (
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
                  <p className="whitespace-pre-wrap leading-relaxed text-[15px]">{parseCovenantMessage(m.content).text}</p>
                  <CovenantAssessmentCard data={parseCovenantMessage(m.content).data} />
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
        <input
          value={input}
          onChange={handleInputChange}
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
      <p className="text-center text-xs text-slate-400 mt-4">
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
