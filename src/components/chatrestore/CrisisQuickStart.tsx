'use client'

import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { usePendingMessage } from '@/components/chatrestore/PendingMessageContext'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Mic, MicOff, Send } from 'lucide-react'

const QUICK_START_OPTIONS = [
  "I just discovered another woman.",
  "I think he is still cheating.",
  "He has emotionally withdrawn.",
  "He wants separation or divorce.",
  "We had a serious argument.",
  "I need help before speaking to him.",
  "I need help setting a boundary.",
  "I want to rebuild trust.",
  "I have another marriage question."
]

export function CrisisQuickStart() {
  const [message, setMessage] = useState('')
  const [isListening, setIsListening] = useState(false)
  const router = useRouter()
  const { status } = useSession()
  const pending = usePendingMessage()

  const handleOptionClick = (option: string) => {
    setMessage(option)
  }

  const toggleListen = () => {
    if (isListening) {
      // In a real implementation, we'd use Web Speech API SpeechRecognition
      setIsListening(false)
      return
    }
    
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert("Voice input is not supported in this browser.");
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results)
        .map((result: any) => result[0])
        .map((result: any) => result.transcript)
        .join('');
      setMessage(transcript);
    };

    recognition.onerror = (event: any) => {
      console.error('Speech recognition error', event.error);
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognition.start();
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!message.trim()) return

    // A signed-in user carries the message across in memory. A signed-out one
    // carries nothing: registration plus email verification can take minutes,
    // and holding crisis text in the browser for that whole window -- where any
    // injected script could read it -- is not worth saving one retype.
    if (status === 'authenticated') {
      pending?.set(message)
      router.push('/chatrestore/chat')
      return
    }

    router.push('/register?callbackUrl=/chatrestore/chat')
  }

  return (
    <div className="max-w-2xl mx-auto bg-white p-6 rounded-xl shadow-lg border border-slate-100">
      <h2 className="text-2xl font-semibold text-slate-800 mb-6 text-center">
        What is happening in your marriage right now?
      </h2>
      
      <div className="flex flex-wrap gap-2 mb-6">
        {QUICK_START_OPTIONS.map((option, idx) => (
          <button
            key={idx}
            onClick={() => handleOptionClick(option)}
            className="px-3 py-2 text-sm bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-full border border-slate-200 transition-colors"
          >
            {option}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="relative">
        <Textarea aria-label="Describe your situation"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Describe your situation or select an option above..."
          className="min-h-[120px] pb-12 resize-none"
        />
        <div className="absolute bottom-3 right-3 flex items-center gap-2">
          <Button 
            type="button" 
            variant="ghost" 
            size="icon"
            onClick={toggleListen}
            className={isListening ? "text-rose-500 animate-pulse" : "text-slate-500"}
          >
            {isListening ? <Mic /> : <MicOff />}
          </Button>
          <Button type="submit" disabled={!message.trim()} className="bg-rose-600 hover:bg-rose-700">
            Get Guidance <Send className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </form>
      
      <p className="text-xs text-center text-slate-500 mt-4">
        By continuing, you understand that ChatRestore provides Christian guidance, not emergency response or licensed therapy.
      </p>
    </div>
  )
}
