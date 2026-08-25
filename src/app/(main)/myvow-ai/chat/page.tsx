import React from 'react'
import { ChatInterface } from '@/components/myvow-ai/ChatInterface'

export default function MyVowAISessionPage() {
  return (
    <div className="bg-slate-100 min-h-screen py-8">
      <div className="container mx-auto px-4">
        <ChatInterface />
      </div>
    </div>
  )
}
