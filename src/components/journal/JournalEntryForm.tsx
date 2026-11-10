'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { CheckCircle2, BookHeart } from 'lucide-react'
import { createJournalEntry } from '@/app/actions/journal'

const MOODS = [
  { value: 'Hopeful', emoji: '🌱' },
  { value: 'Peaceful', emoji: '🕊️' },
  { value: 'Anxious', emoji: '🌪️' },
  { value: 'Heartbroken', emoji: '💔' },
  { value: 'Angry', emoji: '🔥' },
  { value: 'Numb', emoji: '🌫️' }
]

export function JournalEntryForm() {
  const [content, setContent] = useState('')
  const [mood, setMood] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)

  async function handleSubmit() {
    if (!content.trim()) return
    setIsSubmitting(true)
    try {
      await createJournalEntry(content, mood)
      setIsSuccess(true)
      setContent('')
      setMood('')
      setTimeout(() => setIsSuccess(false), 3000)
    } catch (error) {
      console.error(error)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="bg-white rounded-3xl p-6 border border-mv-plum/10 shadow-sm">
      {isSuccess ? (
        <div className="flex flex-col items-center justify-center py-6 animate-in fade-in zoom-in duration-300 text-mv-plum">
          <CheckCircle2 className="w-10 h-10 mb-2 text-mv-rose-ink" />
          <p className="font-bold">Entry safely locked away.</p>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 mb-4">
            <BookHeart className="w-5 h-5 text-mv-leaf" />
            <h3 className="font-serif font-bold text-mv-plum">New Private Entry</h3>
          </div>
          
          <textarea aria-label="Journal entry" 
            value={content}
            onChange={(e) => setContent(e.target.value)}
            disabled={isSubmitting}
            placeholder="What's on your heart today? This is completely private."
            className="w-full bg-mv-mist-soft rounded-xl border border-mv-plum/10 p-4 text-mv-ink resize-none placeholder:text-mv-ink/40 focus:ring-1 focus:ring-mv-rose focus:border-mv-rose"
            rows={5}
          />

          <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase text-mv-ink/65 mb-2">How are you feeling?</p>
              <div className="flex flex-wrap gap-2">
                {MOODS.map(m => (
                  <button
                    key={m.value}
                    onClick={() => setMood(m.value)}
                    className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors border ${mood === m.value ? 'bg-mv-plum text-mv-mist border-mv-plum' : 'bg-white text-mv-ink/70 border-mv-plum/10 hover:border-mv-plum/30'}`}
                  >
                    {m.emoji} {m.value}
                  </button>
                ))}
              </div>
            </div>
            
            <Button 
              onClick={handleSubmit} 
              disabled={isSubmitting || !content.trim()} 
              className="bg-mv-rose hover:bg-mv-rose-soft text-plum-950 font-bold shadow-md h-12 px-6 shrink-0"
            >
              {isSubmitting ? 'Saving...' : 'Save Entry'}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
