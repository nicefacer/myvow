'use client'

import { chatAllowanceLabel } from '@/lib/chatrestore/caps'
import React, { useState, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Mic, MicOff, Send, AlertTriangle, Book, HeartHandshake, CheckCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { usePendingMessage } from '@/components/chatrestore/PendingMessageContext'
import { shouldLockForCrisis } from '@/lib/crisis-lock'
import { CrisisLock } from '@/components/chatrestore/CrisisLock'
import { CounselorOffer } from '@/components/chatrestore/CounselorOffer'
import { AiDisclosureNote } from '@/components/chatrestore/AiDisclosureNote'
import { WebSources } from '@/components/chatrestore/WebSources'
import { SermonSources } from '@/components/chatrestore/SermonSources'
import { practitionerLabels } from '@/lib/chatrestore/section-labels'
import type { AiContextClass } from '@prisma/client'
import { useModalA11y } from '@/hooks/use-modal-a11y'

/**
 * Mirrors MAX_INPUT_LENGTH in src/lib/prompt-firewall.ts. The server is
 * authoritative; this exists so the limit is never hit by surprise mid-thought.
 */
const MAX_MESSAGE_LENGTH = 1000

type CounsellingMode = 'CLINICAL' | 'BIBLICAL' | 'INTEGRATED'

/**
 * Member-facing labels for the three modes.
 *
 * Duplicated from src/lib/sie/modes.ts rather than imported, because that
 * module carries the prompt instructions and the safety floor, and none of
 * that belongs in a client bundle. A test asserts the two lists agree, so
 * the duplication cannot drift silently.
 */
const MODE_OPTIONS: ReadonlyArray<{
  id: CounsellingMode
  label: string
  tagline: string
  description: string
}> = [
  {
    id: 'INTEGRATED',
    label: 'Integrated counselling',
    tagline: 'Combined',
    description:
      'Evidence-based psychological methods alongside relevant biblical principles, without forcing theological interpretations onto clinical problems.',
  },
  {
    id: 'CLINICAL',
    label: 'Clinical counselling',
    tagline: 'Evidence-based',
    description:
      'Psychological assessment, therapeutic interventions, emotional regulation and relationship research.',
  },
  {
    id: 'BIBLICAL',
    label: 'Biblical counselling',
    tagline: 'Scripture-grounded',
    description:
      'Biblical principles, scriptural encouragement, theological interpretation and pastoral guidance.',
  },
]

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  // If assistant, we store the parsed structured response
  structured?: any
}

/**
 * `conversationId` is required for anything to persist: the chat route leaves
 * its thread null when none is supplied and writes no messages at all, which
 * is why history could not be resumed before. The page resolves the thread and
 * unseals its turns server-side, so the encryption key never reaches here.
 */
export function ChatInterface({
  conversationId,
  initialMessages = [],
  locked = false,
  contextClass = 'PERSONAL_SUPPORT',
}: {
  conversationId?: string
  initialMessages?: ChatMessage[]
  /**
   * The capacity this thread is held in, which decides who the answer is
   * addressed to. Defaults to personal support: this surface is a member's own
   * conversation unless the page says otherwise, and that default is also the
   * safe one -- it is the only class the headings below were written for.
   */
  contextClass?: AiContextClass
  /**
   * The member's counseling is closed (a panic or a safety lock). The server
   * sent no id and no history; this opens on the crisis screen, and a code
   * unlock refreshes the page so the server can send them.
   */
  locked?: boolean
} = {}) {
  // Null on a member's own thread, where the headings already address them.
  const practitioner = practitionerLabels(contextClass)
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages)
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [showUpgradeModal, setShowUpgradeModal] = useState(false)
  const [volumeLimit, setVolumeLimit] = useState<{ resetAt: string | null; cap: number | null; plan: string | null }>({ resetAt: null, cap: null, plan: null })
  const [showReviewModal, setShowReviewModal] = useState(false)
  const upgradeRef = useModalA11y<HTMLDivElement>(showUpgradeModal, { onClose: () => setShowUpgradeModal(false) })
  const reviewRef = useModalA11y<HTMLDivElement>(showReviewModal, { onClose: () => setShowReviewModal(false) })
  const [reviewSummary, setReviewSummary] = useState('')
  const [reviewRequested, setReviewRequested] = useState(false)
  // Shown in the modal when the request did not go through. Without it the
  // member was told a person would read their case whether or not anyone had
  // been asked -- the worst thing to be wrong about on this particular button.
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [reviewSending, setReviewSending] = useState(false)
  // The three counselling postures the Scripture Intelligence Engine
  // defines (src/lib/sie/modes.ts). Integrated is the default: it is the
  // posture for someone who wants faith-integrated counselling, which is
  // what nearly everyone arriving here is asking for.
  //
  // These replaced NORMAL / PREPARATION / BOUNDARY / DECISION. Those named
  // what the member wanted doing in one turn; these name which body of
  // knowledge the answer draws on, which is the thing a member can
  // meaningfully consent to. Preparing for a hard conversation, holding a
  // boundary and working through a decision are now needs the assistant
  // reads from the conversation in every mode, rather than a dropdown the
  // member has to find first.
  const [mode, setMode] = useState<CounsellingMode>('INTEGRATED')
  const [isListening, setIsListening] = useState(false)
  // Set when a response trips the safety lock; cleared only by the user's
  // explicit acknowledgement, never by typing.
  //
  // '' rather than null when locked: CrisisLock renders for any non-null
  // reason and prints no reason line for the empty string, which is what the
  // chat route's own refusal sends -- so the two closed paths look the same.
  const [crisisReason, setCrisisReason] = useState<string | null>(locked ? '' : null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const pending = usePendingMessage()
  const router = useRouter()

  useEffect(() => {
    // Closed: nothing to send. A pending opening message is left where it is
    // so the remount after the code unlock can still send it.
    if (locked) return

    // An opening message handed over in memory by the quick-start card. Read
    // once and cleared, so a refresh cannot replay it.
    const initialMsg = pending?.take()
    if (initialMsg) {
      handleSendMessage(initialMsg)
    }
    // Mount only, deliberately: re-running on `locked`, `pending` or a new
    // `handleSendMessage` identity would replay the opening message the
    // comment above says is read once and cleared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const toggleListen = () => {
    if (isListening) {
      setIsListening(false)
      return
    }
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert("Voice input is not supported in this browser.")
      return
    }
    // Web Speech API isn't in TS lib.dom yet, so widen `window` here.
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    const recognition = new SpeechRecognition()
    recognition.continuous = false
    recognition.interimResults = true

    recognition.onstart = () => setIsListening(true)
    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results)
        .map((result: any) => result[0])
        .map((result: any) => result.transcript)
        .join('')
      setInput(transcript)
    }
    recognition.onerror = () => setIsListening(false)
    recognition.onend = () => setIsListening(false)
    recognition.start()
  }

  const handleSendMessage = async (text: string) => {
    if (!text.trim()) return

    const newMessages: ChatMessage[] = [...messages, { role: 'user', content: text }]
    setMessages(newMessages)
    setInput('')
    setIsLoading(true)

    try {
      const res = await fetch('/api/chatrestore/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: newMessages.map(m => ({ role: m.role, content: m.content })),
          // The route takes identity from the session and ignores anything the
          // body claims, so no user id is sent. The thread id is not identity:
          // it is checked for ownership before a single turn is written to it.
          conversationId,
          mode
        })
      })

      // The chat route refuses an unauthenticated or un-consented caller with a
      // machine-readable code. Several dashboards render this component
      // without a gate of their own, so handling it here sends the user
      // somewhere useful instead of showing them a dead error.
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}))
        if (payload?.code === 'CONSENT_REQUIRED') {
          router.push('/chatrestore/consent')
          return
        }
        if (payload?.code === 'AUTH_REQUIRED') {
          router.push('/auth/c/login?callbackUrl=/chatrestore/chat')
          return
        }
        throw new Error(payload?.error || 'API Error')
      }
      if (!res.body) throw new Error('API Error')

      // Reading the streamed JSON object (assuming partial JSON or full JSON at the end)
      // Since ai-sdk streamObject sends text chunks of partial JSON
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let resultText = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        resultText += decoder.decode(value, { stream: true })
      }

      // Try parsing the accumulated text
      // ai-sdk streamObject returns JSON directly if we accumulate it or parses differently.
      // Wait, ai-sdk's toTextStreamResponse() streams partial JSON. 
      // If we wait till the end, it should be a complete JSON string.
      try {
        const structured = JSON.parse(resultText)

        if (structured.upgrade_required) {
          setVolumeLimit({ resetAt: structured.reset_at ?? null, cap: structured.cap ?? null, plan: structured.plan ?? null })
          setShowUpgradeModal(true)
        } else if (structured.fair_use_guard) {
          // Never an upsell moment -- just ask them to slow down.
          setMessages(prev => [...prev, {
            role: 'assistant',
            content: structured.immediate_grounding_action || 'Please wait a moment before sending another message.',
          }])
          return
        }

        setMessages(prev => [...prev, {
          role: 'assistant', 
          content: structured.acknowledgement || "I am here for you.",
          structured 
        }])

        // The safety lock. Raised after the turn is recorded, so the
        // conversation is intact underneath when the user returns to it.
        if (shouldLockForCrisis(structured)) {
          setCrisisReason(structured?.human_escalation?.reason ?? null)
        }
      } catch (e) {
        setMessages(prev => [...prev, { role: 'assistant', content: "I'm sorry, I encountered an error processing your request." }])
      }
      
    } catch (error) {
      console.error(error)
      setMessages(prev => [...prev, { role: 'assistant', content: "Connection error. Please try again." }])
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <>
      {crisisReason !== null && (
        <CrisisLock reason={crisisReason} />
      )}
      <div className="flex flex-col h-[80dvh] min-h-[420px] max-w-4xl mx-auto bg-slate-50 border border-slate-200 rounded-xl overflow-hidden shadow-lg">
        <div className="bg-white p-4 border-b border-slate-200 flex justify-between items-center flex-wrap gap-2">
          <div>
            <h2 className="text-xl font-semibold text-slate-800">ChatRestore</h2>
            <div className="text-sm text-slate-500">24/7 Biblical Guidance</div>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Counselling mode"
              aria-describedby="counselling-mode-description"
              value={mode}
              onChange={(e) => setMode(e.target.value as CounsellingMode)}
              className="text-sm border-slate-200 rounded-md bg-slate-50 text-slate-700 py-1.5 px-3"
            >
              {MODE_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label} ({option.tagline})
                </option>
              ))}
            </select>
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => setShowReviewModal(true)}
              disabled={reviewRequested}
            >
              {reviewRequested ? 'Help Requested' : 'Request A Human Help Now'}
            </Button>
          </div>
        </div>

        {/* What the chosen mode actually does, in the member's own terms.
            A mode that changes how their situation is answered should not be
            a word in a dropdown they have to guess at. */}
        <div
          id="counselling-mode-description"
          className="bg-white px-4 pb-3 -mt-1 text-xs text-slate-500 border-b border-slate-200"
        >
          {MODE_OPTIONS.find((option) => option.id === mode)?.description}
        </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {messages.length === 0 && (
          <div className="text-center text-slate-500 mt-10">
            Tell me what is happening in your marriage right now. I am here to listen and guide you safely.
          </div>
        )}
        
        <div role="log" aria-label="Conversation" aria-busy={isLoading} className="space-y-6">
        {messages.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] p-4 rounded-xl ${msg.role === 'user' ? 'bg-rose-600 text-white rounded-br-none' : 'bg-white border border-slate-200 text-slate-800 rounded-bl-none shadow-sm'}`}>
              
              {msg.role === 'user' ? (
                <div>{msg.content}</div>
              ) : (
                <div className="space-y-4">
                  {/* Assistant response rendering based on structured data */}
                  {msg.structured?.human_escalation?.required && (
                    <div className="bg-red-50 p-3 rounded border border-red-200 text-red-700 flex items-start gap-2">
                      <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" />
                      <div>
                        <strong>Safety Notice:</strong> {msg.structured.human_escalation.reason}
                      </div>
                    </div>
                  )}

                  {msg.structured?.recommend_counselors && <CounselorOffer />}

                  <p className="text-lg text-slate-700 font-medium">
                    {msg.structured?.acknowledgement || msg.content}
                  </p>
                  
                  {msg.structured?.immediate_grounding_action && (
                    <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-slate-700">
                      <strong>{practitioner?.groundingAction ?? 'Take a deep breath'}:</strong>{' '}
                      {msg.structured.immediate_grounding_action}
                    </div>
                  )}

                  {msg.structured?.biblical_principle && (
                    <div className="bg-blue-50/50 p-4 rounded-lg border border-blue-100 space-y-2">
                      <div className="flex items-center gap-2 text-blue-800 font-semibold">
                        <Book className="w-5 h-5" /> Biblical Principle
                      </div>
                      <p className="text-slate-700">{msg.structured.biblical_principle}</p>
                      {msg.structured.scripture_references?.length > 0 && (
                        <p className="text-sm font-medium text-slate-600 border-l-2 border-blue-300 pl-2">
                          {msg.structured.scripture_references.join(', ')} - {msg.structured.scripture_explanation}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Before the steps: these are what to weigh, not what to do. */}
                  {msg.structured?.pastoral_considerations?.length > 0 && (
                    <div className="space-y-2">
                      <strong className="text-slate-800">Worth weighing</strong>
                      <ul className="list-disc pl-6 text-slate-700 space-y-1">
                        {msg.structured.pastoral_considerations.map((item: string, j: number) => (
                          <li key={j}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {msg.structured?.next_steps?.length > 0 && (
                    <div className="space-y-2">
                      <strong className="text-slate-800 flex items-center gap-2">
                        <CheckCircle className="w-4 h-4 text-emerald-600" /> Next Safe Steps
                      </strong>
                      <ul className="list-disc pl-6 text-slate-700 space-y-1">
                        {msg.structured.next_steps.map((step: string, j: number) => (
                          <li key={j}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {msg.structured?.avoid_actions?.length > 0 && (
                    <div className="space-y-2">
                      <strong className="text-slate-800 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-400" /> What to Avoid Right Now
                      </strong>
                      <ul className="list-disc pl-6 text-slate-700 space-y-1">
                        {msg.structured.avoid_actions.map((act: string, j: number) => (
                          <li key={j}>{act}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {msg.structured?.further_study?.length > 0 && (
                    <div className="space-y-2">
                      <strong className="text-slate-800">To study further</strong>
                      <ul className="list-disc pl-6 text-slate-700 space-y-1">
                        {msg.structured.further_study.map((item: string, j: number) => (
                          <li key={j}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {msg.structured?.practical_assignment && (
                    <div className="bg-rose-50 p-3 rounded border border-rose-100 text-plum-950">
                      <strong>{practitioner?.assignment ?? 'Your assignment'}:</strong>{' '}
                      {msg.structured.practical_assignment}
                    </div>
                  )}

                  {msg.structured?.personalised_prayer && (
                    <div className="italic text-slate-600 border-l-4 border-slate-300 pl-4 py-2 mt-4">
                      &ldquo; {msg.structured.personalised_prayer} &rdquo;
                    </div>
                  )}

                  <SermonSources sources={msg.structured?.sermon_sources} />

                  <WebSources sources={msg.structured?.web_sources} />
                </div>
              )}

            </div>
          </div>
        ))}
        </div>
        {isLoading && (
          <div className="flex justify-start">
            <div className="bg-white border border-slate-200 text-slate-500 p-4 rounded-xl rounded-bl-none shadow-sm animate-pulse">
              Praying and seeking guidance...
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="p-4 bg-white border-t border-slate-200">
        <form onSubmit={(e) => { e.preventDefault(); handleSendMessage(input) }} className="relative flex items-end gap-2">
          <Textarea aria-label="Your response"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSendMessage(input)
              }
            }}
            placeholder="Type your response here..."
            maxLength={MAX_MESSAGE_LENGTH}
            className="min-h-[60px] resize-none pb-4"
          />
          {input.length >= MAX_MESSAGE_LENGTH - 100 && (
            <p className="mt-1 text-right text-xs text-slate-500">
              {input.length} / {MAX_MESSAGE_LENGTH}
            </p>
          )}
          <div className="flex flex-col gap-2 shrink-0">
            <Button 
              type="button" 
              variant="outline" 
              size="icon"
              onClick={toggleListen}
              className={isListening ? "text-rose-500 border-rose-200 bg-rose-50 animate-pulse" : "text-slate-500"}
            >
              {isListening ? <Mic /> : <MicOff />}
            </Button>
            <Button type="submit" disabled={!input.trim() || isLoading} className="bg-rose-600 hover:bg-rose-700">
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </form>
        <AiDisclosureNote />
      </div>
      </div>

      {showUpgradeModal && (() => {
        // Already on Stander -> the only place left to go is Miracle. Free ->
        // Stander is the usual path. Either way this is never a dead end: the
        // reset time below is real, and "Request A Human Help Now" stays
        // available regardless of the message limit.
        const targetTier = volumeLimit.plan === 'STANDER' ? 'MIRACLE' : 'STANDER'
        const resetText = volumeLimit.resetAt
          ? new Date(volumeLimit.resetAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
          : null
        return (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
            <div ref={upgradeRef} role="dialog" aria-modal="true" aria-labelledby="upgrade-modal-title" className="bg-white rounded-xl shadow-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
              <div className="bg-gradient-to-r from-rose-500 to-rose-700 p-6 text-white text-center">
                <HeartHandshake className="w-12 h-12 mx-auto mb-4 opacity-90" aria-hidden="true" />
                <h2 id="upgrade-modal-title" className="text-2xl font-bold">Deepen Your Journey</h2>
                <p className="opacity-90 mt-2">
                  {volumeLimit.cap
                    ? `You've used your ${volumeLimit.cap} messages for this 3-hour window.`
                    : "You've reached your message limit for now."}
                </p>
                {resetText && (
                  <p className="opacity-80 mt-1 text-sm">Your next message is available around {resetText}.</p>
                )}
              </div>
              <div className="p-6 space-y-6">
                <div className="space-y-3">
                  <h3 className="font-semibold text-slate-800">
                    Upgrade to {targetTier === 'MIRACLE' ? 'Miracle Mirror' : 'Covenant Stander'}
                  </h3>
                  <ul className="space-y-2 text-slate-600 text-sm">
                    {targetTier === 'MIRACLE' ? (
                      <>
                        <li className="flex items-center gap-2"><CheckCircle className="w-4 h-4 text-emerald-500" /> {chatAllowanceLabel('MIRACLE')}</li>
                        <li className="flex items-center gap-2"><CheckCircle className="w-4 h-4 text-emerald-500" /> Custom AI prayer & fasting plans</li>
                        <li className="flex items-center gap-2"><CheckCircle className="w-4 h-4 text-emerald-500" /> Prayer Circles and Retreats access</li>
                      </>
                    ) : (
                      <>
                        <li className="flex items-center gap-2"><CheckCircle className="w-4 h-4 text-emerald-500" /> {chatAllowanceLabel('STANDER')}</li>
                        <li className="flex items-center gap-2"><CheckCircle className="w-4 h-4 text-emerald-500" /> Learning Path + gamified quizzes</li>
                        <li className="flex items-center gap-2"><CheckCircle className="w-4 h-4 text-emerald-500" /> Faster, priority support</li>
                      </>
                    )}
                  </ul>
                </div>
                <div className="flex flex-col gap-3">
                  <Button
                    className="w-full bg-rose-600 hover:bg-rose-700"
                    onClick={async () => {
                      try {
                        const res = await fetch('/api/stripe/checkout', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ tier: targetTier })
                        })
                        if (res.ok) {
                          const data = await res.json()
                          if (data.url) {
                            window.location.href = data.url
                          }
                        }
                      } catch (e) {
                        console.error('Upgrade error', e)
                      }
                    }}
                  >
                    Upgrade Now
                  </Button>
                  <Button variant="ghost" className="w-full" onClick={() => setShowUpgradeModal(false)}>
                    Not now
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {showReviewModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div ref={reviewRef} role="dialog" aria-modal="true" aria-labelledby="review-modal-title" className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <h2 id="review-modal-title" className="text-2xl font-bold text-slate-800 mb-2">Request A Human Help Now</h2>
            <p className="text-slate-600 mb-4 text-sm">
              Our compassionate coaches will review your AI conversation summary and provide personalized, biblical feedback. (This is typically a paid feature).
            </p>
            <Textarea aria-label="What should the reviewer focus on"
              value={reviewSummary}
              onChange={(e) => setReviewSummary(e.target.value)}
              placeholder="Briefly describe what you'd like the reviewer to focus on..."
              className="mb-4 min-h-[100px]"
            />
            {reviewError && (
              <p role="alert" className="mb-3 text-sm text-red-600">{reviewError}</p>
            )}
            <div className="flex gap-3">
              <Button className="w-full bg-plum-800 hover:bg-plum-900" disabled={reviewSending} onClick={async () => {
                setReviewError(null)
                setReviewSending(true)
                try {
                  // No userId in the body: the route takes the subject from the
                  // session. It used to be sent from here as a hardcoded
                  // 'user123', so every request was for a member who does not
                  // exist -- and the empty catch below meant the modal still
                  // closed and still said the review had been requested.
                  const res = await fetch('/api/chatrestore/request-review', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ summary: reviewSummary || 'Please review my case.' })
                  })
                  if (!res.ok) {
                    const payload = await res.json().catch(() => ({}))
                    setReviewError(payload?.error ?? 'That did not go through. Please try again.')
                    return
                  }
                  setReviewRequested(true)
                  setShowReviewModal(false)
                } catch {
                  setReviewError('That did not go through. Please try again.')
                } finally {
                  setReviewSending(false)
                }
              }}>
                {reviewSending ? 'Sending...' : 'Submit for Review'}
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => setShowReviewModal(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

