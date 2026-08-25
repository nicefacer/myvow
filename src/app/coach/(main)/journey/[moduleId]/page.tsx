'use client'

import { useState, use } from 'react'
import { useRouter } from 'next/navigation'
import { X, CheckCircle2, PlayCircle } from 'lucide-react'

export default function ModulePage(props: { params: Promise<{ moduleId: string }> }) {
  const params = use(props.params)
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [completed, setCompleted] = useState(false)

  const steps = [
    {
      type: 'video',
      title: 'The Forgiveness Challenge',
      content: 'Watch this 3-minute video on how to release bitterness before you approach your spouse.'
    },
    {
      type: 'exercise',
      title: 'Identify the Root',
      content: 'Write down one specific instance where you felt misunderstood this week.'
    },
    {
      type: 'prayer',
      title: 'Guided Prayer',
      content: 'Lord, give me the strength to forgive as I have been forgiven. Soften my heart.'
    }
  ]

  async function handleNext() {
    if (step < steps.length - 1) {
      setStep(step + 1)
    } else {
      try {
        await fetch('/api/coach/journey/progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ moduleId: params.moduleId, xpEarned: 50 })
        })
      } catch (e) {
        console.error('Failed to save progress', e)
      }
      setCompleted(true)
    }
  }

  function handleFinish() {
    router.push('/coach/journey')
  }

  if (completed) {
    return (
      <div className="fixed inset-0 z-50 bg-emerald-500 flex flex-col items-center justify-center text-white animate-in slide-in-from-bottom duration-500 px-4">
        <CheckCircle2 className="w-32 h-32 mb-8 animate-bounce" />
        <h1 className="text-4xl font-black mb-4 text-center">Module Completed!</h1>
        <p className="text-emerald-100 text-lg mb-12 font-bold">+50 XP Earned</p>
        
        <button 
          onClick={handleFinish}
          className="w-full max-w-sm bg-white text-emerald-600 font-bold py-4 rounded-2xl shadow-xl hover:scale-105 transition-transform"
        >
          Continue Journey
        </button>
      </div>
    )
  }

  const currentStep = steps[step]

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col">
      {/* Header */}
      <div className="h-16 flex items-center px-4 border-b">
        <button onClick={() => router.push('/coach/journey')} className="p-2 hover:bg-slate-100 rounded-full">
          <X className="w-6 h-6 text-slate-400" />
        </button>
        <div className="flex-1 mx-4 h-3 bg-slate-100 rounded-full overflow-hidden">
          <div 
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${((step) / steps.length) * 100}%` }}
          />
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col justify-center max-w-lg mx-auto w-full px-6 py-12">
        <div className="animate-in fade-in slide-in-from-right duration-300">
          <span className="inline-block px-3 py-1 bg-slate-100 text-slate-500 font-bold text-xs uppercase tracking-widest rounded-full mb-6">
            {currentStep.type}
          </span>
          <h2 className="text-3xl font-bold text-slate-800 mb-6">{currentStep.title}</h2>
          
          {currentStep.type === 'video' && (
            <div className="aspect-video bg-slate-900 rounded-2xl flex items-center justify-center mb-6 shadow-lg">
              <PlayCircle className="w-16 h-16 text-white/50" />
            </div>
          )}

          <p className="text-lg text-slate-600 leading-relaxed mb-12">
            {currentStep.content}
          </p>

          {currentStep.type === 'exercise' && (
            <textarea 
              className="w-full h-32 bg-slate-50 border-2 border-slate-200 rounded-2xl p-4 focus:border-emerald-500 focus:ring-emerald-500 resize-none text-slate-700"
              placeholder="Type your reflection here..."
            />
          )}
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="p-4 sm:p-6 border-t bg-white flex justify-center">
        <button 
          onClick={handleNext}
          className="w-full max-w-lg bg-emerald-500 text-white font-bold text-lg py-4 rounded-2xl border-b-[6px] border-emerald-700 hover:bg-emerald-400 hover:translate-y-1 hover:border-b-[4px] active:translate-y-2 active:border-b-0 transition-all"
        >
          Check
        </button>
      </div>
    </div>
  )
}
