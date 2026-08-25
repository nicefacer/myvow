import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowUpRight, Sparkles } from 'lucide-react'
import { ChatInterface } from '@/components/myvow-ai/ChatInterface'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'MyVow AI · MyVow',
  description: 'Your scripture-anchored AI companion.',
}

export const dynamic = 'force-dynamic'

export default async function DashboardMyVowAIPage() {
  const user = await requireUser('/auth/c/login')

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-mv-plum flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-mv-rose" />
            MyVow AI
          </h1>
          <p className="text-slate-500 mt-1">
            Hello {user.firstName} — scripture-anchored guidance, any hour of the day.
          </p>
        </div>
        <Link
          href="/myvow-ai/plan"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-mv-plum hover:text-mv-rose transition"
        >
          View your 7-day plan
          <ArrowUpRight className="w-4 h-4" />
        </Link>
      </div>

      <ChatInterface />
    </div>
  )
}
