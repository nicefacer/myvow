'use client'

import { useState } from 'react'
import { Smile, Frown, Meh, HeartPulse, Flame, CheckCircle2 } from 'lucide-react'

const MOODS = [
  { id: 'joyful', label: 'Joyful', icon: Smile, color: 'text-green-500', bg: 'bg-green-100 hover:bg-green-200 border-green-200' },
  { id: 'peaceful', label: 'Peaceful', icon: HeartPulse, color: 'text-blue-500', bg: 'bg-blue-100 hover:bg-blue-200 border-blue-200' },
  { id: 'neutral', label: 'Neutral', icon: Meh, color: 'text-gray-500', bg: 'bg-gray-100 hover:bg-gray-200 border-gray-200' },
  { id: 'anxious', label: 'Anxious', icon: Frown, color: 'text-orange-500', bg: 'bg-orange-100 hover:bg-orange-200 border-orange-200' },
  { id: 'angry', label: 'Angry', icon: Flame, color: 'text-red-500', bg: 'bg-red-100 hover:bg-red-200 border-red-200' },
]

export function MoodJournal() {
  const [selectedMood, setSelectedMood] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedMood) return
    
    setSubmitError(null)
    try {
      const res = await fetch('/api/coach/mood', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mood: selectedMood.toUpperCase(), note })
      })
      // "Mood Logged Successfully" used to show whether or not it was.
      if (!res.ok) {
        const payload = await res.json().catch(() => null)
        setSubmitError(payload?.error ?? 'Your check-in was not saved. Please try again.')
        return
      }
      setSubmitted(true)
    } catch (error) {
      console.error('Failed to log mood', error)
      setSubmitError('Your check-in was not saved. Please try again.')
    }
  }

  if (submitted) {
    return (
      <div className="bg-mv-mist-soft rounded-3xl p-6 border border-mv-plum/10 flex flex-col items-center text-center">
        <CheckCircle2 className="w-12 h-12 text-mv-rose-ink mb-3" />
        <h3 className="font-bold text-mv-plum text-lg">Mood Logged Successfully</h3>
        <p className="text-sm text-mv-ink/70 mt-1">
          Thank you for checking in. ChatRestore is analyzing your mood trends to provide better support.
        </p>
      </div>
    )
  }

  return (
    <div className="bg-white rounded-3xl p-6 shadow-sm border border-mv-plum/10">
      <h3 className="font-serif font-bold text-mv-plum text-xl mb-1">Daily Check-In</h3>
      <p className="text-sm text-mv-ink/65 mb-6">How are you feeling about your marriage today?</p>
      
      <form onSubmit={handleSubmit}>
        <div className="flex justify-between items-center mb-6 overflow-x-auto pb-2 gap-2">
          {MOODS.map((mood) => (
            <button
              key={mood.id}
              type="button"
              onClick={() => setSelectedMood(mood.id)}
              className={`flex flex-col items-center gap-2 p-3 rounded-2xl border transition-all flex-shrink-0 w-[72px] ${mood.bg} ${
                selectedMood === mood.id ? 'ring-2 ring-mv-plum ring-offset-2 scale-105' : 'opacity-70 hover:opacity-100'
              }`}
            >
              <mood.icon className={`w-8 h-8 ${mood.color}`} />
              <span className="text-[11px] font-bold uppercase tracking-wider text-mv-ink">{mood.label}</span>
            </button>
          ))}
        </div>

        {selectedMood && (
          <div className="animate-in fade-in slide-in-from-top-4 duration-300">
            <textarea aria-label="Private note"
              placeholder="Want to add a private note about why you feel this way?"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full h-24 rounded-2xl border-mv-plum/20 focus:border-mv-rose focus:ring-mv-rose text-sm p-4 mb-4 resize-none bg-mv-mist-soft"
            />
            {submitError && (
              <p role="alert" className="mb-3 text-sm text-red-600">{submitError}</p>
            )}
            <button 
              type="submit"
              className="w-full bg-mv-plum text-mv-mist font-bold py-3 rounded-xl hover:bg-mv-plum/90 transition-colors"
            >
              Log Mood & Earn 10 XP
            </button>
          </div>
        )}
      </form>
    </div>
  )
}
