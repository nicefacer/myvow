import type { Metadata } from 'next'
import { PlanView } from '@/components/myvow-ai/plan-view'

export const metadata: Metadata = {
  title: 'Your 7-Day Restoration Plan · ChatRestore',
  description: 'A personalized 7-day biblical restoration plan drawn from your assessment.',
}

// Dynamic — this page always reads live plan state; no static prerender.
export const dynamic = 'force-dynamic'

export default function PlanPage() {
  return (
    <div className="bg-mv-mist-soft min-h-[100dvh]">
      <PlanView />
    </div>
  )
}
