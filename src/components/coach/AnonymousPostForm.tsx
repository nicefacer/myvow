'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Lock, CheckCircle2 } from 'lucide-react'
import { createAnonymousPost } from '@/app/actions/community'

export function AnonymousPostForm({ groupId }: { groupId: string }) {
  const [content, setContent] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)

  async function handleSubmit() {
    if (!content.trim()) return
    setIsSubmitting(true)
    try {
      await createAnonymousPost(content, groupId)
      setIsSuccess(true)
      setContent('')
      setTimeout(() => setIsSuccess(false), 3000)
    } catch (error) {
      console.error(error)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="bg-mv-mist-soft rounded-2xl p-4 border border-mv-mist mb-8 transition-all">
      {isSuccess ? (
        <div className="flex flex-col items-center justify-center py-6 animate-in fade-in zoom-in duration-300 text-mv-plum">
          <CheckCircle2 className="w-10 h-10 mb-2 text-mv-rose-ink" />
          <p className="font-bold">Wisdom shared securely.</p>
          <p className="text-xs opacity-70">+15 XP earned</p>
        </div>
      ) : (
        <>
          <textarea aria-label="Anonymous post" 
            value={content}
            onChange={(e) => setContent(e.target.value)}
            disabled={isSubmitting}
            placeholder="Ask a question or share a burden safely. Your identity will be completely hidden from the community."
            className="w-full bg-transparent border-none focus:ring-0 p-0 text-mv-ink resize-none placeholder:text-mv-ink/40 disabled:opacity-50"
            rows={3}
          />
          <div className="flex justify-between items-center mt-4 pt-4 border-t border-mv-plum/5">
            <span className="text-xs text-mv-ink/65 flex items-center gap-1">
              <Lock className="w-3 h-3" /> 100% Anonymous
            </span>
            <Button 
              onClick={handleSubmit} 
              disabled={isSubmitting || !content.trim()} 
              className="bg-mv-plum hover:bg-mv-plum-soft text-mv-mist"
            >
              {isSubmitting ? 'Posting...' : 'Post Anonymously'}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
