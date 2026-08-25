'use client'

import { useState } from 'react'
import { AlertOctagon, PhoneCall, HeartHandshake, X } from 'lucide-react'
import { useRouter } from 'next/navigation'

export function CrisisSOSButton() {
  const [isOpen, setIsOpen] = useState(false)
  const router = useRouter()

  async function handleTriggerCrisis(type: string) {
    try {
      // Optional: still log it to the backend for metrics, but we immediately redirect.
      fetch('/api/coach/crisis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger: type })
      }).catch(console.error)

      router.push(`/coach/chat?mode=crisis&trigger=${type}`)
      setIsOpen(false)
    } catch (error) {
      console.error('Failed to trigger crisis', error)
    }
  }

  return (
    <>
      {/* Floating Button */}
      <button 
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 bg-red-600 hover:bg-red-700 text-white p-4 rounded-full shadow-lg shadow-red-600/30 flex items-center gap-2 transition-transform hover:scale-105 z-40"
      >
        <AlertOctagon className="w-6 h-6 animate-pulse" />
        <span className="font-bold pr-2 hidden md:inline">Crisis SOS</span>
      </button>

      {/* Modal */}
      {isOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl relative animate-in fade-in zoom-in duration-200">
            
            <button 
              onClick={() => setIsOpen(false)}
              className="absolute top-6 right-6 p-2 bg-mv-mist-soft rounded-full hover:bg-mv-mist transition-colors"
            >
              <X className="w-5 h-5 text-mv-ink/60" />
            </button>

            <div className="text-center mb-8">
              <div className="mx-auto w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mb-4">
                <AlertOctagon className="w-8 h-8 text-red-600" />
              </div>
              <h2 className="text-2xl font-serif font-bold text-mv-plum mb-2">Are you in a crisis?</h2>
              <p className="text-mv-ink/70">
                Take a deep breath. You are not alone. Select what you are facing right now, and we will guide you through it immediately.
              </p>
            </div>

            <div className="grid gap-3 mb-6">
              <button 
                onClick={() => handleTriggerCrisis('HEATED_ARGUMENT')}
                className="w-full text-left p-4 rounded-2xl border border-red-100 hover:border-red-300 hover:bg-red-50 transition-colors flex items-center justify-between group"
              >
                <div>
                  <div className="font-bold text-red-900">Heated Argument</div>
                  <div className="text-xs text-red-700/70">Get de-escalation steps & guided prayer</div>
                </div>
                <HeartHandshake className="w-5 h-5 text-red-400 group-hover:text-red-600 transition-colors" />
              </button>
              
              <button 
                onClick={() => handleTriggerCrisis('TEMPTATION')}
                className="w-full text-left p-4 rounded-2xl border border-mv-plum/10 hover:border-mv-plum/30 hover:bg-mv-mist-soft transition-colors flex items-center justify-between group"
              >
                <div>
                  <div className="font-bold text-mv-plum">Facing Temptation</div>
                  <div className="text-xs text-mv-ink/60">Scriptures and immediate accountability</div>
                </div>
              </button>

              <button 
                onClick={() => handleTriggerCrisis('EMOTIONAL_BREAKDOWN')}
                className="w-full text-left p-4 rounded-2xl border border-mv-plum/10 hover:border-mv-plum/30 hover:bg-mv-mist-soft transition-colors flex items-center justify-between group"
              >
                <div>
                  <div className="font-bold text-mv-plum">Overwhelming Despair</div>
                  <div className="text-xs text-mv-ink/60">Comforting Psalms and AI encouragement</div>
                </div>
              </button>
            </div>

            <div className="mt-6 pt-6 border-t border-mv-plum/10 text-center">
              <p className="text-xs text-mv-ink/60 mb-3">If you are in physical danger or experiencing severe mental health distress:</p>
              <a href="tel:911" className="inline-flex items-center justify-center gap-2 w-full bg-mv-ink text-white py-3 rounded-xl font-bold hover:bg-black transition-colors">
                <PhoneCall className="w-5 h-5" /> Call Emergency Services
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
