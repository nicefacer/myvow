'use client'

import React, { useState, useCallback } from 'react'
import { ChatInterface } from '@/components/chatrestore/ChatInterface'
import type { AiContextClass } from '@prisma/client'
import { PanicAnchor } from '@/components/chatrestore/PanicAnchor'
import { DecoyReadings } from '@/components/chatrestore/DecoyReadings'

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  structured?: any
}

interface ChatSessionContainerProps {
  conversationId?: string
  initialMessages?: ChatMessage[]
  /** The member's counseling is closed: open on the crisis screen. */
  locked?: boolean
  /**
   * Passed straight through to ChatInterface, which uses it to decide who the
   * answers are addressed to. This page is reachable by a coach or staff
   * member as well, and their threads are not about their own marriage.
   */
  contextClass?: AiContextClass
}

/**
 * Wraps ChatInterface and PanicAnchor with strict lifecycle isolation.
 *
 * When panic is triggered, ChatInterface is immediately unmounted from the
 * React virtual DOM tree. This destroys all active chat DOM nodes, frees
 * unencrypted chat messages and draft state from RAM, and renders the decoy
 * readings screen without any background overlays.
 */
export function ChatSessionContainer({
  conversationId,
  initialMessages = [],
  locked = false,
  contextClass,
}: ChatSessionContainerProps) {
  const [panicked, setPanicked] = useState(false)

  const handlePanic = useCallback(() => {
    setPanicked(true)
  }, [])

  if (panicked) {
    return <DecoyReadings />
  }

  return (
    <>
      <div className="bg-slate-100 min-h-screen py-8">
        <div className="container mx-auto px-4">
          <ChatInterface
            conversationId={conversationId}
            initialMessages={initialMessages}
            locked={locked}
            contextClass={contextClass}
          />
        </div>
      </div>
      <PanicAnchor conversationId={conversationId} onPanic={handlePanic} />
    </>
  )
}
